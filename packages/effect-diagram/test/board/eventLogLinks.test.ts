/**
 * The way a commit takes from a board to the event log's syncs, as a trace shows it: each commit made in a span is
 * linked to by the round of each sync that takes it in, once, whether it waited for its board's sync or went to the log
 * as it landed, and the link is a flow arrow in a Perfetto trace. A commit made in no span, or in one the tracer made
 * off, is linked to by none, and a sync links to no other document's.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Observe from "effect-diagram/Observe"
import * as Testing from "effect-diagram/testing/text"
import * as Kanban from "effect-diagram/types/kanban"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import * as Tracer from "effect/Tracer"
import { initial } from "../laws/kanbanSync.ts"

const log = EventLog.layerEventLog.pipe(
  Layer.provide(EventJournal.layerMemory),
  Layer.provide(
    Layer.succeed(
      EventLog.Identity,
      EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
    )
  )
)

const replica = (id: string) =>
  Board.make(Kanban.Kanban, initial, { animate: false, replica: id }).pipe(Effect.provide(BoardEventLog.layer))

/** The card c renamed, and the wait till a board shows the name. */
const renamed = (board: Board.Board<Kanban.Kanban>, name: string) =>
  board.edit([{ op: "replace", path: "/cards/c/name", value: name }])
const shows = (board: Board.Board<Kanban.Kanban>, name: string) =>
  Stream.runHead(
    Stream.filter(SubscriptionRef.changes(board.state), (s) => Array.some(s.model.cards, (c) => c.name === name))
  )

const SYNC = "effect-diagram/eventlog/sync"

/** A run's spans as its tracer made them, whose links keep their attributes, and under it what a capture keeps. */
const traceOf = <E>(
  effect: (spans: ReadonlyArray<Tracer.Span>) => Effect.Effect<
    void,
    E,
    Effect.Services<ReturnType<typeof replica>> | EventLog.EventLog
  >
) =>
  Effect.suspend(() => {
    const spans: Array<Tracer.Span> = []
    const tracer = Tracer.make({
      span: (options) => {
        const span = Tracer.nativeTracer.span(options)
        spans.push(span)
        return span
      }
    })
    return Effect.gen(function*() {
      yield* Effect.scoped(effect(spans)).pipe(Effect.provide(Layer.merge(log, Testing.fixedText())))
      return { spans, bundle: (yield* Observe.Captures).bundle() }
    }).pipe(Effect.provide(Observe.layerCapture({ service: "test" })), Effect.withTracer(tracer))
  })

/** Each link of a sync's round: the commit's span, by name, what it says it is, and the replica whose round it is. */
const linksOf = (spans: ReadonlyArray<Tracer.Span>): ReadonlyArray<string> => {
  const rounds = Array.filter(spans, (s) => s.name === SYNC)
  const links = Array.flatMap(rounds, (round) =>
    Array.map(round.links, ({ attributes, span }) => {
      const from = Array.findFirst(spans, (o) => o.traceId === span.traceId && o.spanId === span.spanId)
      return `${Option.getOrUndefined(from)?.name} ${String(attributes["ed.link"])} ${
        String(round.attributes.get("replica"))
      }`
    }))
  return links.sort()
}

describe("a commit's way to the event log's syncs", () => {
  it.effect("each round links to the commits it takes in, held and live, and Perfetto draws each as an arrow", () =>
    Effect.gen(function*() {
      const { bundle, spans } = yield* traceOf(() =>
        Effect.gen(function*() {
          const a = yield* replica("a")
          const b = yield* replica("b")
          yield* Effect.withSpan(renamed(a, "held"), "commit/held")
          yield* BoardEventLog.sync(b, { documentId: "one" })
          yield* BoardEventLog.sync(a, { documentId: "one" })
          yield* shows(b, "held")
          yield* Effect.withSpan(renamed(a, "live"), "commit/live")
          yield* shows(b, "live")
          yield* renamed(a, "untraced")
          yield* shows(b, "untraced")
          yield* Effect.withTracerEnabled(Effect.withSpan(renamed(a, "off"), "commit/off"), false)
          yield* shows(b, "off")
        })
      )
      expect(linksOf(spans)).toEqual([
        "commit/held eventlog.outbox a",
        "commit/held eventlog.outbox b",
        "commit/live eventlog.outbox a",
        "commit/live eventlog.outbox b"
      ])
      const arrows = Array.filter(Observe.toPerfetto(bundle).traceEvents, (e) => e.cat === "eventlog.outbox")
      expect(Array.map(arrows, (e) => e.ph).sort()).toEqual(["f", "f", "f", "f", "s", "s", "s", "s"])
    }))

  it.effect("a sync links to no commit of another document's", () =>
    Effect.gen(function*() {
      const { spans } = yield* traceOf((made) =>
        Effect.gen(function*() {
          const a = yield* replica("a")
          const b = yield* replica("b")
          yield* BoardEventLog.sync(a, { documentId: "one" })
          yield* BoardEventLog.sync(b, { documentId: "two" })
          yield* Effect.withSpan(renamed(a, "mine"), "commit/a")
          yield* Effect.withSpan(renamed(b, "theirs"), "commit/b")
          // At most 2,000 turns, till both are linked to: each sync hears the other's commit too.
          for (let turn = 0; turn < 2_000 && linksOf(made).length < 2; turn++) yield* Effect.yieldNow
        })
      )
      expect(linksOf(spans)).toEqual(["commit/a eventlog.outbox a", "commit/b eventlog.outbox b"])
    }))
})
