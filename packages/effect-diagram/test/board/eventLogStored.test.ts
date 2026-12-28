/**
 * A document that pages on two versions share. What 3.0.0 wrote in the log for one flowchart, four edits and an undo is
 * kept here to the byte. The same edits write the same bytes now, so a page on 3.0 reads what this one writes; and a
 * board that finds those entries in its log ends at the model they make, so this one reads what a page on 3.0 wrote.
 * Under the TestClock every time is 0 ms, so an entry's time is its count and its replica.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import * as Testing from "effect-diagram/testing/text"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Base64 from "effect/encoding/Base64"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import * as Redacted from "effect/Redacted"
import * as Result from "effect/Result"
import * as SubscriptionRef from "effect/SubscriptionRef"

type Model = Flowchart.Flowchart

const DOCUMENT = "orders"

/** The entries of 3.0.0, each `ModelPatched`, its payload in base64: the edits in order, then the undo of the last. */
const WRITTEN = [
  "qQEgoMn5iioFBXVzZXLIl6DvMwZvcmRlcnOw+sXybhOh15/eJgKJ4qf9TgDQzNrbbwFhyKqBxHxyAjIKbnRgNtC82pchGXsiaWQiOiJjIiwibGFi" +
  "ZWwiOiJTaGlwIn2w0+mhQggvbm9kZXMvLT0KbnRgNtC82pchJHsiZnJvbSI6ImIiLCJ0byI6ImMiLCJsYWJlbCI6InBhaWQifbDT6aFCCC9lZGdl" +
  "cy8t",
  "ZSCgyfmKKgUFdXNlcsiXoO8zBm9yZGVyc7D6xfJuE6HXn94mBInip/1OANDM2ttvAWHIqoHEfC4BLAq5tk/60LzalyENIlBheSBieSBjYXJkIrDT" +
  "6aFCDi9ub2Rlcy9iL2xhYmVs",
  "TyCgyfmKKgUFdXNlcsiXoO8zBm9yZGVyc7D6xfJuE6HXn94mBonip/1OANDM2ttvAWHIqoHEfBgBFgrKPRLjsNPpoUILL2VkZ2VzL2EtPmI=",
  "uQEgoMn5iioFBXVzZXLIl6DvMwZvcmRlcnOw+sXybhOh15/eJgiJ4qf9TgDQzNrbbwFhyKqBxHyBAQIfCm50YDbQvNqXIQgiT3JkZXJzIrDT6aFC" +
  "Bi90aXRsZV8KbnRgNtC82pchR3siZGlyZWN0aW9uIjoiTFIiLCJydWxlcyI6W3siX3RhZyI6IlBpbiIsInBhcnQiOiJjIiwieCI6MTIwLjUsInki" +
  "OjQwfV19sNPpoUIHL2xheW91dA==",
  "XSCgyfmKKgUFdW5kb8iXoO8zBm9yZGVyc7D6xfJuE6HXn94mConip/1OANDM2ttvAWHIqoHEfCYCEQrKPRLjsNPpoUIGL3RpdGxlEgrKPRLjsNPp" +
  "oUIHL2xheW91dA=="
] as const

const initial: Model = {
  nodes: [{ id: "a", label: "Order" }, { id: "b", label: "Pay" }],
  edges: [{ from: "a", to: "b" }]
}
/** A node and a line to it, a label, a line taken away, and a title with a layout of its own: the last is undone. */
const edits: ReadonlyArray<(model: Model) => Model> = [
  (m) => ({
    ...m,
    nodes: [...m.nodes, { id: "c", label: "Ship" }],
    edges: [...m.edges ?? [], { from: "b", to: "c", label: "paid" }]
  }),
  (m) => ({ ...m, nodes: Array.map(m.nodes, (n) => (n.id === "b" ? { ...n, label: "Pay by card" } : n)) }),
  (m) => ({ ...m, edges: Array.filter(m.edges ?? [], (e) => e.to !== "b") }),
  (m) => ({
    ...m,
    title: "Orders",
    layout: { direction: "LR", rules: [{ _tag: "Pin", part: "c", x: 120.5, y: 40 }] }
  })
]
const ended: Model = {
  nodes: [{ id: "a", label: "Order" }, { id: "b", label: "Pay by card" }, { id: "c", label: "Ship" }],
  edges: [{ from: "b", to: "c", label: "paid" }]
}

const identity = EventLog.Identity.of({ publicKey: "test", privateKey: Redacted.make(new Uint8Array(32)) })
const inMemory = EventLog.layerEventLog.pipe(
  Layer.provideMerge(EventJournal.layerMemory),
  Layer.provide(Layer.succeed(EventLog.Identity, identity))
)
const play = Effect.provide(Layer.merge(inMemory, Testing.fixedText()))

/** A board of the document on `replica`, kept in step with it. */
const synced = Effect.fnUntraced(function*(replica: string) {
  const made = yield* Board.makeRecorded(Flowchart.Flowchart)(initial, { animate: false, replica })
    .pipe(Effect.provide(BoardEventLog.layer))
  yield* BoardEventLog.sync(made.board, { documentId: DOCUMENT })
  return made
})

const modelOf = ({ board }: Board.Recorded<Model>) => Effect.map(SubscriptionRef.get(board.state), (s) => s.model)

describe("Board/EventLog: a document shared with a page on 3.0", () => {
  it.effect("writes four edits and an undo as 3.0.0 did, to the byte", () =>
    Effect.gen(function*() {
      const a = yield* synced("a")
      for (const edit of edits) {
        yield* a.board.update(edit)
        yield* a.settle
      }
      yield* a.board.undo
      yield* a.settle
      expect(yield* modelOf(a)).toEqual(ended)
      const entries = yield* (yield* EventJournal.EventJournal).entries
      expect(Array.map(entries, (e) => [e.event, e.primaryKey, Base64.encode(e.payload)]))
        .toEqual(Array.map(WRITTEN, (payload) => ["ModelPatched", DOCUMENT, payload]))
    }).pipe(Effect.scoped, play))

  it.effect("ends at the model 3.0.0's entries make, on a board that made none of them", () =>
    Effect.gen(function*() {
      const journal = yield* EventJournal.EventJournal
      yield* journal.writeMany({
        entries: Array.map(WRITTEN, (payload) => ({
          event: "ModelPatched",
          primaryKey: DOCUMENT,
          payload: Result.getOrThrow(Base64.decode(payload))
        })),
        effect: () => Effect.void
      })
      const b = yield* synced("b")
      yield* b.settle
      expect(yield* modelOf(b)).toEqual(ended)
    }).pipe(Effect.scoped, play))
})
