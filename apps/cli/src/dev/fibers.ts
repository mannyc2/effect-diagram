/**
 * Fiber forensics over a recording's `FiberEvent`s (category `FIBER`): each fiber's life and the time it spent waiting
 * (`fiberReport`), which fiber waited on which at a moment (`waitGraph`), and the waits that could never end
 * (`deadlocks`).
 *
 * The events follow the host's conventions: a `block` names what the fiber waits on as `<kind>:<what>` (`fiber:#7` is a
 * join on fiber `#7`; the other kinds are `deferred`, `queue`, `semaphore`, `latch`, `pubsub`, `sleep` and `unknown`),
 * and it stays open until the fiber's next `unblock`, its next `block` or its `end`. A wait still open when the
 * recording stops is counted up to the recording's last entry. Times are the entries' own, in milliseconds.
 *
 * A deadlock is a cycle among joins open at one time. A fiber waits on one thing at a time, so the joins open at a
 * moment form a graph (`effect/Graph`) in which each fiber has at most one outgoing edge; a cycle can only close when
 * a join opens, so the search runs then, and takes the cycles from the graph's strongly connected components. The host's
 * own `deadlock` events (`on` holding `#1 -> #2 -> #1`) are cycles too.
 */
import type * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Graph from "effect/Graph"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as String from "effect/String"

/** One fiber's life: when it started and ended (ms since the epoch), how, and how long and how often it waited or spun. */
export interface FiberRow {
  readonly fiber: string
  readonly parent?: string
  readonly start: number
  readonly end?: number
  readonly ms?: number
  readonly exit?: string
  readonly blockedMs: number
  readonly blocks: number
  readonly spins: number
}

/** The waits of one kind (`fiber`, `queue`, `sleep`, ...): how many, their time in all, and the longest. */
export interface WaitRow {
  readonly kind: string
  readonly waits: number
  readonly ms: number
  readonly maxMs: number
}

/**
 * A recording's fibers: each fiber's row (by start), the waits by kind (the longest in all first; their `ms` sum to the
 * rows' `blockedMs`), the deadlocks, the fibers that died with no one to join them, the fibers that ran past the
 * starvation threshold without yielding, and the fibers that started and never ended.
 */
export interface FiberReport {
  readonly fibers: ReadonlyArray<FiberRow>
  readonly waits: ReadonlyArray<WaitRow>
  readonly deadlocks: ReadonlyArray<ReadonlyArray<string>>
  readonly unjoinedDefects: ReadonlyArray<{ readonly fiber: string; readonly message: string }>
  readonly starving: ReadonlyArray<{ readonly fiber: string; readonly spins: number; readonly longestMs: number }>
  readonly leaked: ReadonlyArray<string>
}

type FiberEvent = Extract<Observe.Event, { readonly _tag: "FiberEvent" }>

/** A fiber event, and when the sink took it. */
interface Seen {
  readonly seq: number
  readonly at: number
  readonly event: FiberEvent
}

/** The fiber events of a recording, in the order the sink took them. */
const fiberEvents = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<Seen> => {
  const seen: Array<Seen> = []
  for (const entry of entries) {
    if (entry.event._tag === "FiberEvent") seen.push({ seq: entry.seq, at: entry.at, event: entry.event })
  }
  return Array.sort(seen, Order.mapInput(Order.Number, (s: Seen) => s.seq))
}

/** When a recording stops: its last entry's time, or 0 when it holds none. */
const endOf = (entries: ReadonlyArray<Observe.Entry>): number =>
  entries.length === 0 ? 0 : Array.reduce(entries, -Infinity, (last, entry) => Math.max(last, entry.at))

/** What a wait is on, `<kind>:<what>`: its kind (`unknown` when none is said) and the rest. */
const waitOf = (on: string | undefined): { readonly kind: string; readonly what: string } => {
  if (on === undefined || on === "") return { kind: "unknown", what: "" }
  return Option.match(String.indexOf(on, ":"), {
    onNone: () => ({ kind: on, what: "" }),
    onSome: (colon) => ({ kind: String.slice(on, 0, colon), what: String.slice(on, colon + 1) })
  })
}

/** The fiber a join waits on (`fiber:#7` is `#7`), or `undefined` for a wait of another kind. */
const joinedOf = (on: string | undefined): string | undefined => {
  const wait = waitOf(on)
  return wait.kind === "fiber" && wait.what !== "" ? wait.what : undefined
}

/** The milliseconds a spin says (`"12.5ms"`), 0 when it says none. */
const spinMs = (on: string | undefined): number => {
  const ms = globalThis.Number.parseFloat(on ?? "")
  return globalThis.Number.isFinite(ms) ? ms : 0
}

/**
 * Fiber ids in order: `#2` before `#10` (by number when both are `#<n>`), any other id after them, by text. The first
 * fiber of a cycle is the least in this order, so a cycle found twice is told the same way.
 */
const fiberOrder: Order.Order<string> = Order.make((a, b) => {
  const x = /^#(\d+)$/.exec(a)?.[1]
  const y = /^#(\d+)$/.exec(b)?.[1]
  if (x !== undefined && y !== undefined) return Order.Number(globalThis.Number(x), globalThis.Number(y))
  if (x !== undefined) return -1
  if (y !== undefined) return 1
  return Order.String(a, b)
})

/** A cycle begun at its least fiber, its order kept. */
const canonical = (cycle: ReadonlyArray<string>): ReadonlyArray<string> => {
  const least = Array.reduce(cycle, 0, (best, fiber, i) => fiberOrder(fiber, cycle[best] ?? fiber) < 0 ? i : best)
  return [...Array.drop(cycle, least), ...Array.take(cycle, least)]
}

// ── A fiber's life ────────────────────────────────────────────────────────────────────────────────────────────────────

interface Life {
  readonly fiber: string
  parent: string | undefined
  start: number
  started: boolean
  end: number | undefined
  exit: string | undefined
  blockedMs: number
  blocks: number
  spins: number
  longestSpin: number
  open: { readonly kind: string; readonly at: number } | undefined
}

interface Tally {
  waits: number
  ms: number
  maxMs: number
}

/** What `fiberReport` carries from one event to the next. */
interface Reading {
  readonly lives: Map<string, Life>
  readonly waits: Map<string, Tally>
  readonly defects: Array<{ readonly fiber: string; readonly message: string }>
}

const lifeOf = (reading: Reading, fiber: string, at: number): Life => {
  const known = reading.lives.get(fiber)
  if (known !== undefined) return known
  const made: Life = {
    fiber,
    parent: undefined,
    start: at,
    started: false,
    end: undefined,
    exit: undefined,
    blockedMs: 0,
    blocks: 0,
    spins: 0,
    longestSpin: 0,
    open: undefined
  }
  reading.lives.set(fiber, made)
  return made
}

/** Ends a fiber's open wait at `at`, and counts it to the fiber and to its kind. */
const closeWait = (reading: Reading, life: Life, at: number): void => {
  const open = life.open
  if (open === undefined) return
  life.open = undefined
  const ms = Math.max(0, at - open.at)
  life.blockedMs += ms
  const tally = reading.waits.get(open.kind) ?? { waits: 0, ms: 0, maxMs: 0 }
  tally.waits++
  tally.ms += ms
  tally.maxMs = Math.max(tally.maxMs, ms)
  reading.waits.set(open.kind, tally)
}

/** Takes one fiber event into the reading. */
const readEvent = (reading: Reading, { at, event }: Seen): void => {
  const life = lifeOf(reading, event.fiber, at)
  switch (event.op) {
    case "start":
      life.started = true
      life.start = at
      if (event.parent !== undefined) life.parent = event.parent
      return
    case "end":
      closeWait(reading, life, at)
      life.end = at
      if (event.exit !== undefined) life.exit = event.exit
      return
    case "block":
      closeWait(reading, life, at)
      life.open = { kind: waitOf(event.on).kind, at }
      life.blocks++
      return
    case "unblock":
      closeWait(reading, life, at)
      return
    case "defect":
      reading.defects.push({ fiber: event.fiber, message: event.exit ?? event.on ?? "defect" })
      return
    case "spin":
      life.spins++
      life.longestSpin = Math.max(life.longestSpin, spinMs(event.on))
      return
    case "deadlock":
      return
  }
}

const rowOf = (life: Life): FiberRow => ({
  fiber: life.fiber,
  ...(life.parent === undefined ? {} : { parent: life.parent }),
  start: life.start,
  ...(life.end === undefined ? {} : { end: life.end, ms: life.end - life.start }),
  ...(life.exit === undefined ? {} : { exit: life.exit }),
  blockedMs: life.blockedMs,
  blocks: life.blocks,
  spins: life.spins
})

const byStart = Order.combine(
  Order.mapInput(Order.Number, (life: Life) => life.start),
  Order.mapInput(fiberOrder, (life: Life) => life.fiber)
)

/**
 * A recording's fibers: each fiber's life and waits, the waits by kind, its deadlocks, its unjoined defects, its
 * starving fibers (by spins, then by the longest spin) and the fibers that started and never ended (by start).
 */
export const fiberReport = (entries: ReadonlyArray<Observe.Entry>): FiberReport => {
  const reading: Reading = { lives: new Map(), waits: new Map(), defects: [] }
  for (const seen of fiberEvents(entries)) readEvent(reading, seen)
  const last = endOf(entries)
  for (const life of reading.lives.values()) closeWait(reading, life, last)
  const lives = Array.sort([...reading.lives.values()], byStart)
  const waits = Array.sort(
    Array.map([...reading.waits], ([kind, tally]): WaitRow => ({ kind, ...tally })),
    Order.combine(
      Order.flip(Order.mapInput(Order.Number, (row: WaitRow) => row.ms)),
      Order.mapInput(Order.String, (row: WaitRow) => row.kind)
    )
  )
  const starving = Array.sort(
    Array.map(
      Array.filter(lives, (life) => life.spins > 0),
      (life) => ({ fiber: life.fiber, spins: life.spins, longestMs: life.longestSpin })
    ),
    Order.combine(
      Order.flip(Order.mapInput(Order.Number, (s: FiberReport["starving"][number]) => s.spins)),
      Order.flip(Order.mapInput(Order.Number, (s: FiberReport["starving"][number]) => s.longestMs))
    )
  )
  return {
    fibers: Array.map(lives, rowOf),
    waits,
    deadlocks: deadlocks(entries),
    unjoinedDefects: reading.defects,
    starving,
    leaked: Array.map(Array.filter(lives, (life) => life.started && life.end === undefined), (life) => life.fiber)
  }
}

// ── The wait graph ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A join open: the fiber waited on, and the wait as the event said it (`fiber:#7`). */
interface Join {
  readonly joined: string
  readonly on: string
}

/** Opens or closes a fiber's join as one event says. */
const applyJoin = (open: Map<string, Join>, event: FiberEvent): void => {
  if (event.op === "block") {
    const joined = joinedOf(event.on)
    if (joined === undefined) open.delete(event.fiber)
    else open.set(event.fiber, { joined, on: event.on ?? `fiber:${joined}` })
  } else if (event.op === "unblock" || event.op === "end") {
    open.delete(event.fiber)
  }
}

/** The joins open as a graph: a node a fiber (its id), an edge from a waiting fiber to the one it joins. */
const graphOf = (open: ReadonlyMap<string, Join>): Graph.DirectedGraph<string, string> =>
  Graph.directed<string, string>((graph) => {
    const nodes = new Map<string, Graph.NodeIndex>()
    const node = (fiber: string): Graph.NodeIndex => {
      const known = nodes.get(fiber)
      if (known !== undefined) return known
      const made = Graph.addNode(graph, fiber)
      nodes.set(fiber, made)
      return made
    }
    for (const [fiber, join] of open) Graph.addEdge(graph, node(fiber), node(join.joined), join.on)
    return undefined
  })

/**
 * Which fiber waited on which at `at` (ms since the epoch; the recording's end when absent): an edge from each fiber in
 * a join open then to the fiber it joins, its data the wait (`fiber:#7`). Waits of other kinds are not edges.
 */
export const waitGraph = (
  entries: ReadonlyArray<Observe.Entry>,
  at?: number
): Graph.DirectedGraph<string, string> => {
  const open = new Map<string, Join>()
  for (const seen of fiberEvents(entries)) {
    if (at !== undefined && seen.at > at) break
    applyJoin(open, seen.event)
  }
  return graphOf(open)
}

/** Whether following the joins from `fiber` comes back to it: the only way the join it just opened closes a cycle. */
const closesCycle = (open: ReadonlyMap<string, Join>, fiber: string): boolean => {
  let at = open.get(fiber)?.joined
  for (let step = 0; at !== undefined && step <= open.size; step++) {
    if (at === fiber) return true
    at = open.get(at)?.joined
  }
  return false
}

/**
 * The cycles among the joins open: the graph's strongly connected components of more than one fiber, or of one that
 * joins itself, each walked along its joins from its least fiber.
 */
const cyclesOf = (open: ReadonlyMap<string, Join>): ReadonlyArray<ReadonlyArray<string>> => {
  const graph = graphOf(open)
  const fiberAt = (index: Graph.NodeIndex): string | undefined => Option.getOrUndefined(Graph.getNode(graph, index))
  const cycles: Array<ReadonlyArray<string>> = []
  for (const component of Graph.stronglyConnectedComponents(graph)) {
    const first = component[0]
    if (first === undefined || (component.length === 1 && !Graph.hasEdge(graph, first, first))) continue
    const fibers = Array.filter(Array.map(component, fiberAt), (f): f is string => f !== undefined)
    const least = Array.reduce(fibers, fibers[0] ?? "", (a, b) => fiberOrder(b, a) < 0 ? b : a)
    const cycle = [least]
    for (let at = open.get(least)?.joined; at !== undefined && at !== least; at = open.get(at)?.joined) {
      cycle.push(at)
      if (cycle.length > fibers.length) break
    }
    cycles.push(cycle)
  }
  return cycles
}

/** The cycle a `deadlock` event says (`on`: `#1 -> #2 -> #1`), or the fiber alone when it says none. */
const cycleSaid = (event: FiberEvent): ReadonlyArray<string> => {
  const fibers = Array.filter(Array.map(String.split(event.on ?? "", "->"), String.trim), (f) => f !== "")
  if (fibers.length === 0) return [event.fiber]
  return fibers.length > 1 && fibers[0] === fibers[fibers.length - 1] ? Array.dropRight(fibers, 1) : fibers
}

/**
 * Every deadlock of a recording, in the order they came about, each a cycle of fibers once (begun at its least fiber):
 * the cycles among the joins open at any one time (the strongly connected components of the wait graph when a join
 * opens and closes one), and the cycles the host's `deadlock` events say.
 */
export const deadlocks = (entries: ReadonlyArray<Observe.Entry>): ReadonlyArray<ReadonlyArray<string>> => {
  const open = new Map<string, Join>()
  const found: Array<ReadonlyArray<string>> = []
  const known = new Set<string>()
  const add = (cycle: ReadonlyArray<string>): void => {
    const told = canonical(cycle)
    const key = Array.join(told, " -> ")
    if (known.has(key)) return
    known.add(key)
    found.push(told)
  }
  for (const { event } of fiberEvents(entries)) {
    if (event.op === "deadlock") {
      add(cycleSaid(event))
      continue
    }
    applyJoin(open, event)
    if (event.op === "block" && open.has(event.fiber) && closesCycle(open, event.fiber)) {
      for (const cycle of cyclesOf(open)) add(cycle)
    }
  }
  return found
}
