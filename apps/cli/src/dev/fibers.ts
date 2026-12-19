/**
 * Fiber forensics over a recording's `FiberEvent`s (category `FIBER`): each fiber's life and the time it spent waiting
 * (`fiberReport`), which fiber waited on which at a moment (`waitGraph`), and the waits that could never end
 * (`deadlocks`).
 *
 * The events follow the host's conventions: a `block` names what the fiber waits on as `<kind>:<what>` (`fiber:#7` is a
 * join on fiber `#7`, `fiber:#2,#3` a join on both, as `Fiber.joinAll`, a race or a concurrent `forEach` waits; the
 * other kinds are `deferred`, `queue`, `semaphore`, `latch`, `pubsub`, `sleep` and `unknown`), and it stays open until
 * the fiber's next `unblock`, its next `block` or its `end`. A fiber id is `#7`, or `123:#7` when bundles of several
 * processes were merged (the process id first). A wait still open when the recording stops is counted up to the
 * recording's last entry. Times are the entries' own, in milliseconds.
 *
 * A deadlock is a cycle among joins open at one time. The joins open at a moment form a graph (`effect/Graph`), an
 * edge from each waiting fiber to each fiber it joins. A join on several fibers waits on each of them (as `joinAll`
 * does), so a cycle through any one of them is a deadlock; a race whose other fiber ends would have gone on, and is
 * reported all the same. A cycle can only close when a join opens, so the search runs then: the elementary cycles
 * through the fiber that just blocked, within its strongly connected component. The host's own `deadlock` events (`on`
 * holding `#1 -> #2 -> #1`) are cycles too.
 */
import * as Observe from "@effect-diagram/doc/Observe"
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

/** Whether an event is a fiber's own: its start, a wait, its end. */
const isFiberEvent = Observe.Event.isAnyOf(["FiberEvent"])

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
    if (isFiberEvent(entry.event)) seen.push({ seq: entry.seq, at: entry.at, event: entry.event })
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

/**
 * The fibers a join waits on, each once, in the order said: `fiber:#7` is `#7`, `fiber:#2,#3` is `#2` and `#3`, and
 * `fiber:123:#2,123:#3` is `123:#2` and `123:#3`. None for a wait of another kind.
 */
const joinedOf = (on: string | undefined): ReadonlyArray<string> => {
  const wait = waitOf(on)
  if (wait.kind !== "fiber") return []
  return Array.dedupe(Array.filter(Array.map(String.split(wait.what, ","), String.trim), String.isNonEmpty))
}

/** The milliseconds a spin says (`"12.5ms"`), 0 when it says none. */
const spinMs = (on: string | undefined): number => {
  const ms = globalThis.Number.parseFloat(on ?? "")
  return globalThis.Number.isFinite(ms) ? ms : 0
}

/** A fiber id's parts: the process it is qualified by (`123` of `123:#7`, `""` for `#7`) and its number. */
const idParts = (id: string): { readonly process: string; readonly n: number } | undefined => {
  const match = /^(?:([^:]+):)?#(\d+)$/.exec(id)
  return match === null ? undefined : { process: match[1] ?? "", n: globalThis.Number(match[2]) }
}

/** Processes in order: none first, then by number when both are numbers (`45` before `123`), else by text. */
const processOrder: Order.Order<string> = Order.make((a, b) => {
  if (a === b) return 0
  if (a === "" || b === "") return a === "" ? -1 : 1
  const numeric = /^\d+$/.test(a) && /^\d+$/.test(b)
  return numeric ? Order.Number(globalThis.Number(a), globalThis.Number(b)) : Order.String(a, b)
})

/**
 * Fiber ids in order: `#2` before `#10` (by number when both are `#<n>`), a process's (`123:#2`) after the unqualified
 * ones and by process, any other id after them all, by text. The first fiber of a cycle is the least in this order, so
 * a cycle found twice is told the same way.
 */
const fiberOrder: Order.Order<string> = Order.make((a, b) => {
  const x = idParts(a)
  const y = idParts(b)
  if (x !== undefined && y !== undefined) {
    const process = processOrder(x.process, y.process)
    return process !== 0 ? process : Order.Number(x.n, y.n)
  }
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

/** A join open: the fibers waited on (one or more), and the wait as the event said it (`fiber:#7`, `fiber:#2,#3`). */
interface Join {
  readonly joined: ReadonlyArray<string>
  readonly on: string
}

/** Opens or closes a fiber's join as one event says. */
const applyJoin = (open: Map<string, Join>, event: FiberEvent): void => {
  if (event.op === "block") {
    const joined = joinedOf(event.on)
    if (joined.length === 0) open.delete(event.fiber)
    else open.set(event.fiber, { joined, on: event.on ?? `fiber:${Array.join(joined, ",")}` })
  } else if (event.op === "unblock" || event.op === "end") {
    open.delete(event.fiber)
  }
}

/** The joins open as a graph, and each fiber's node in it. */
interface WaitGraph {
  readonly graph: Graph.DirectedGraph<string, string>
  readonly nodes: ReadonlyMap<string, Graph.NodeIndex>
}

/** The joins open as a graph: a node a fiber (its id), an edge from a waiting fiber to each fiber it joins. */
const graphOf = (open: ReadonlyMap<string, Join>): WaitGraph => {
  const nodes = new Map<string, Graph.NodeIndex>()
  const graph = Graph.directed<string, string>((mutable) => {
    const node = (fiber: string): Graph.NodeIndex => {
      const known = nodes.get(fiber)
      if (known !== undefined) return known
      const made = Graph.addNode(mutable, fiber)
      nodes.set(fiber, made)
      return made
    }
    for (const [fiber, join] of open) {
      for (const joined of join.joined) Graph.addEdge(mutable, node(fiber), node(joined), join.on)
    }
    return undefined
  })
  return { graph, nodes }
}

/**
 * Which fiber waited on which at `at` (ms since the epoch; the recording's end when absent): an edge from each fiber in
 * a join open then to each fiber it joins, its data the wait (`fiber:#7`, or `fiber:#2,#3` on both edges of a join on
 * two). Waits of other kinds are not edges.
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
  return graphOf(open).graph
}

/** Whether following the joins from `fiber` comes back to it: the only way the join it just opened closes a cycle. */
const closesCycle = (open: ReadonlyMap<string, Join>, fiber: string): boolean => {
  const seen = new Set<string>()
  const stack = [...(open.get(fiber)?.joined ?? [])]
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    if (at === fiber) return true
    if (seen.has(at)) continue
    seen.add(at)
    stack.push(...(open.get(at)?.joined ?? []))
  }
  return false
}

/** The most cycles one join is taken to close, and the most steps their search takes: a dense graph has very many. */
const MAX_CYCLES = 64
const MAX_STEPS = 10_000

/** The fibers of the strongly connected component `fiber` is in: the only ones a cycle through it can pass. */
const componentOf = (open: ReadonlyMap<string, Join>, fiber: string): ReadonlySet<string> => {
  const { graph, nodes } = graphOf(open)
  const index = nodes.get(fiber)
  const components = Graph.stronglyConnectedComponents(graph)
  const component = Array.findFirst(components, (c) => index !== undefined && Array.contains(c, index))
  const indices: ReadonlyArray<Graph.NodeIndex> = Option.getOrElse(component, () => [])
  return new Set(Array.flatMap(indices, (i) => Option.toArray(Graph.getNode(graph, i))))
}

/**
 * The elementary cycles through `fiber` among the joins open, each from `fiber` along its joins: a depth-first search
 * of the simple paths from `fiber` back to it, kept to its strongly connected component and to the joins' order as
 * said. At most `MAX_CYCLES` of them, in at most `MAX_STEPS` steps.
 */
const cyclesThrough = (open: ReadonlyMap<string, Join>, fiber: string): ReadonlyArray<ReadonlyArray<string>> => {
  const within = componentOf(open, fiber)
  const cycles: Array<ReadonlyArray<string>> = []
  const path = [fiber]
  const onPath = new Set([fiber])
  /** Each fiber on the path, and how many of its joins the search has followed. */
  const next: Array<number> = [0]
  for (let steps = 0; path.length > 0 && cycles.length < MAX_CYCLES && steps < MAX_STEPS; steps++) {
    const depth = path.length - 1
    const at = path[depth] ?? fiber
    const tried = next[depth] ?? 0
    const target = open.get(at)?.joined[tried]
    if (target === undefined) {
      path.pop()
      next.pop()
      onPath.delete(at)
      continue
    }
    next[depth] = tried + 1
    if (target === fiber) cycles.push([...path])
    else if (within.has(target) && !onPath.has(target)) {
      path.push(target)
      next.push(0)
      onPath.add(target)
    }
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
 * Every deadlock of a recording, in the order they came about, each an elementary cycle of fibers once (begun at its
 * least fiber): the cycles among the joins open at any one time (those through a fiber whose join closes them, found
 * when it opens), and the cycles the host's `deadlock` events say.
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
      for (const cycle of cyclesThrough(open, event.fiber)) add(cycle)
    }
  }
  return found
}
