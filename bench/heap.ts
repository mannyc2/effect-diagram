// MAP.md's "What else is watched", memory in a drag: what a board's drawer and a drag keep is let go, so the heap
// comes back. Each input here is work a page does over and over: a diagram read and drawn on a board, a board
// measured again, a node dragged and dropped. The heap is read, the work is done `times`
// times, and the heap is read again. What the second reading has over the first is held to a budget in
// budgets.json: about three times what the work leaves once, and under what a diagram kept for each draw or
// each drop leaves.
//
// A reading is the least of three, each taken after a turn of the event loop and a collection Bun is made to run
// in full. The turn is for what JavaScript lets go only when a turn ends: a WeakRef that was read keeps its
// object until then, and a FinalizationRegistry is told later still. Nothing drawn here has either today, and
// twenty runs with no turn read the same. A probe that kept such a registry read 31 and 50 MB more for the
// same drags with no turn, so the turn stays for the day a cache here is a WeakRef. The work runs a few times
// before the first reading, so the code a first run compiles and the widths of the words it measures are in
// both readings: with none, the same diagrams left 3,191 thousand bytes where they leave 600. And bench/run.ts
// runs this file in a process of its own, so no other measure's leavings are in either.
//
//   bun bench/heap.ts                       every input, as a table
//   bun bench/heap.ts --json                the same as JSON, as bench/run.ts reads it
//   bun run bench --check --only heap       each input held to its budget, as the bench gate holds it
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { heapStats } from "bun:jsc"
import { Console, Effect, Option, Result, Schema } from "effect"
import { Command, Flag } from "effect/cli"
import * as Board from "../src/draw/Board.ts"
import * as Diagram from "../src/model/Diagram.ts"
import * as Mark from "../src/model/Mark.ts"
import * as PictureOps from "../src/picture/Picture.ts"
import { Drag } from "../src/drag/index.ts"
import * as Flowchart from "../src/types/Flowchart.ts"
import { Ptr } from "../examples/index.ts"

/** Each input's reading, as this file prints it for bench/run.ts: its budget's key in budgets.json, and the heap before the work and after it, in bytes, each after a collection. */
export const Rows = Schema.Array(Schema.Struct({
  key: Schema.Literals(["diagrams", "measures", "drags"]),
  input: Schema.String,
  before: Schema.Number,
  after: Schema.Number,
  ms: Schema.Number
}))

export type Row = (typeof Rows.Type)[number]

const READINGS = 3

/** The heap's size once nothing more can be collected: the least of a few readings, each a turn of the event loop and a full collection after the last. */
const settled = async (): Promise<number> => {
  let least = Infinity
  for (let reading = 0; reading < READINGS; reading++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    Bun.gc(true)
    least = Math.min(least, heapStats().heapSize)
  }
  return least
}

/** The work run `warm` times unread, then `times` times between two readings of the heap. */
const held = async (key: Row["key"], input: string, warm: number, times: number, work: (index: number) => void): Promise<Row> => {
  for (let index = 0; index < warm; index++) work(index)
  const before = await settled()
  const began = performance.now()
  for (let index = 0; index < times; index++) work(warm + index)
  const ms = performance.now() - began
  return { key, input, before, after: await settled(), ms }
}

const STEPS = 12

/** A flow of twelve steps, three of its lines with words. */
const FLOW = {
  title: "A flow of twelve steps",
  nodes: Object.fromEntries(Array.from({ length: STEPS }, (_, at) => [`n${at}`, { label: `Step ${at + 1} of the flow` }])),
  edges: Array.from({ length: STEPS - 1 }, (_, at) => ({ from: `n${at}`, to: `n${at + 1}`, ...(at % 4 === 0 ? { label: "and then" } : {}) }))
}

/** The flow made anew, with the same words, as a page makes a diagram each time it reads its text. */
const flow = (): Diagram.Made => Diagram.make(FLOW)

/** The rooms a board finds itself in: none yet, a desk's, a tablet's and a phone's. */
const ROOMS = [undefined, 1200, 700, 390] as const

/** A board in a room, and the cards it measured there, by their marks' ids. */
const roomed = (room: number | undefined, sizes: Board.Model["sizes"] = {}): Board.Model => ({ ...Board.init({ id: "flow" }), width: Option.fromUndefinedOr(room), sizes })

/** What a board of the flow draws, held to a drawing with its steps in it. */
const drawn = (model: Board.Model, state: Diagram.Diagram): void => {
  if (Board.drawn(model, { type: Flowchart.type, state }).marks.length < STEPS) throw new Error("the heap bench's flow didn't draw")
}

/**
 * A diagram made and drawn on a board both ways a page draws one: as `Diagram.make` wrote it, before the board has
 * its room; and checked first, as one a reader gave is, and fitted to the room the board measured.
 */
const readAndDrawn = (index: number): void => {
  const made = flow()
  drawn(roomed(undefined), made)
  drawn(roomed(ROOMS[index % ROOMS.length]), Result.getOrThrow(Flowchart.checked(made)))
}

/** One board measured again and again: the same diagram drawn with a card measured another size, in each room in turn. */
const measured = (): (index: number) => void => {
  const made = flow()
  return (index) => drawn(roomed(ROOMS[index % ROOMS.length], { "node:n0": { width: 164 + (index % 40), height: 52 + (index % 9) } }), made)
}

/**
 * A page that edits PTR's feeds on a board with the drag a page gives a flowchart, as the board's own update runs
 * it: a node pressed at its middle, moved twice onto the middle of the node two after it, let go, and its drop
 * ended as a reader who asked for less motion has it. The page keeps each drop, so the next drag starts from the
 * diagram the last one made. A press draws every state the node can go to, so the flowchart is PTR's feeds, whose
 * press takes tens of milliseconds, and not bench/drag.ts's hundred nodes, whose press takes most of a second.
 */
const dragged = (): (index: number) => void => {
  const allow = [Drag.of(Flowchart)]
  let model = Board.init({ id: "feeds" })
  let state: Diagram.Diagram = Ptr.feeds
  const ids = Ptr.feeds.nodes.map((node) => node.id)
  /** One event through the board's update, the page keeping a drop, and what the board asked. */
  const step = (event: Board.Event): ReadonlyArray<Board.Request<Diagram.Diagram>> => {
    const [next, requests] = Board.update(model, event, { type: Flowchart.type, state, allow })
    model = next
    for (const request of requests) if (request._tag === "Dropped") state = request.state
    return requests
  }
  return (index) => {
    const [part, onto] = [`node:${ids[index % ids.length]}`, `node:${ids[(index + 2) % ids.length]}`]
    const picture = Flowchart.type.draw(state)
    const [mark, target] = [PictureOps.find(picture, part), PictureOps.find(picture, onto)]
    if (mark === undefined || target === undefined) throw new Error(`the heap bench's feeds has no ${part} or ${onto}`)
    const from = Mark.middle(mark)
    const to = Mark.middle(target)
    const by = { x: to.x - from.x, y: to.y - from.y }
    const before = state
    step({ _tag: "Grabbed", id: part, at: from })
    step({ _tag: "Moved", at: { x: from.x + by.x / 2, y: from.y + by.y / 2 } })
    step({ _tag: "Moved", at: to })
    const asked = step({ _tag: "Released", at: to })
    if (state === before) throw new Error(`the heap bench's drag of ${part} changed nothing`)
    for (const request of asked) if (request._tag === "Frame") step({ _tag: "Frame", ticket: request.ticket, now: 0, isReduced: true })
    if (Option.isSome(model.play.playing)) throw new Error(`the heap bench's drop of ${part} still plays`)
  }
}

/** Every input's heap before and after its work. */
export const rows = async (): Promise<ReadonlyArray<Row>> => [
  await held("diagrams", "a thousand diagrams read and drawn on a board", 100, 1000, readAndDrawn),
  await held("measures", "one board measured a thousand times", 100, 1000, measured()),
  await held("drags", "a hundred drags of a node, PTR's feeds", 10, 100, dragged())
]

const command = Command.make(
  "heap",
  { json: Flag.Boolean("json").pipe(Flag.withDefault(false)) },
  Effect.fnUntraced(function*({ json }) {
    const found = yield* Effect.promise(() => rows())
    if (json) {
      yield* Console.log(JSON.stringify(found))
    } else {
      const pad = (text: string, width: number): string => text.padEnd(width)
      yield* Console.log(`${pad("input", 48)}${pad("before", 12)}${pad("after", 12)}${pad("more", 12)}took`)
      for (const row of found) {
        const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(2)} MB`
        yield* Console.log(`${pad(row.input, 48)}${pad(mb(row.before), 12)}${pad(mb(row.after), 12)}${pad(`${((row.after - row.before) / 1000).toFixed(0)} kB`, 12)}${row.ms.toFixed(0)} ms`)
      }
    }
  })
)

if (import.meta.main) {
  Command.run(command, { version: "0.1.0" }).pipe(Effect.provide(BunServices.layer), BunRuntime.runMain)
}
