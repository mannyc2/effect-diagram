/**
 * The dev runtimes' fibers, watched: a supervisor that turns each fiber's start, waits and end into `FiberEvent`s
 * (`FiberTimelineSupervisor`, `ED_FIBERS`), and a watchdog that, once the fibers go quiet, dumps every fiber with its
 * stack and finds a cycle of fibers each joining the next (`watchdog`, `ED_WATCHDOG_MS`). Dev-only, as `./telemetry.ts`
 * is, which puts both in effect.
 *
 * What the watchdog cannot see: it runs on the one thread the program runs on, its check a timer of that thread's
 * event loop (`FiberDiagnostics.watch`). A program stuck in synchronous code (a loop that never yields, a blocking
 * call) holds the event loop, so the check never runs and no dump is made, however long the stall: it finds fibers that
 * wait forever (a deadlock, a deferred never completed, I/O that never answers), not a thread that never lets go. A
 * heartbeat from a worker thread could only say that the main thread stopped answering, not where, since a worker reads
 * no fiber of the main thread's; a profiler (`bun --cpu-prof`) says where.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Console from "effect/Console"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import * as FiberDiagnostics from "effect/FiberDiagnostics"
import * as FileSystem from "effect/FileSystem"
import * as Formatter from "effect/Formatter"
import * as Graph from "effect/Graph"
import * as Latch from "effect/Latch"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Pool from "effect/Pool"
import * as Predicate from "effect/Predicate"
import * as PubSub from "effect/PubSub"
import * as Queue from "effect/Queue"
import * as References from "effect/References"
import type * as Scope from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as String from "effect/String"
import type * as Supervisor from "effect/Supervisor"
import * as Tracer from "effect/Tracer"

// ── Writing in the background ─────────────────────────────────────────────────────────────────────────────────────────

/** Runs a write in the background of the layer's scope, which waits for it to finish before it closes. */
export type Run = (effect: Effect.Effect<void, never, FileSystem.FileSystem | Path.Path>) => Fiber.Fiber<void, never>

/** `bytes` in `file`, its folder made; text is added to what the file holds. */
export const writeOut = (file: string, bytes: Uint8Array | string) =>
  Effect.gen(function*() {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.makeDirectory(path.dirname(path.resolve(file)), { recursive: true })
    yield* Predicate.isString(bytes) ? fs.writeFileString(file, bytes, { flag: "a" }) : fs.writeFile(file, bytes)
  })

/** What a defect is, in one line: its message, or its printed form. */
export const defectOf = (cause: Cause.Cause<unknown>): string => {
  const defect = Option.match(Array.findFirst(cause.reasons, Cause.isDieReason), {
    onNone: () => Cause.squash(cause),
    onSome: (reason) => reason.defect
  })
  const text = Predicate.isError(defect) ? defect.message : Formatter.format(defect)
  return String.slice(0, 300)(String.replace(text, /\s*\n\s*/g, " "))
}

// ── The timeline ──────────────────────────────────────────────────────────────────────────────────────────────────────

type AnyFiber = Fiber.Fiber<unknown, unknown>

/** A fiber as events name it: `#<id>`. */
const idOf = (fiber: AnyFiber): string => `#${fiber.id}`

/**
 * The span a fiber is in, as an event is filed under it: none outside a span, and none inside one the tracer made off
 * (`Effect.withTracerEnabled(false)`, `Observe.without`), a `NoopSpan` whose trace and span ids are both `"noop"`, as
 * the library's own boundaries have it (`Observe.bound`).
 */
export const linkOf = (fiber: AnyFiber): Observe.Link | undefined => {
  const span = Context.getOrUndefined(fiber.context, Tracer.ParentSpan)
  return span === undefined || span.traceId === "noop" || span.spanId === "noop"
    ? undefined
    : { trace: span.traceId, span: span.spanId }
}

/** The fibers a wait is on: a join's, or a collection's (`Fiber.joinAll`, a race, a concurrent `forEach`). */
const fibersIn = (on: object): ReadonlyArray<AnyFiber> =>
  Fiber.isFiber(on)
    ? [on]
    : Array.isArray(on) || Predicate.isSet(on)
    ? Array.filter(Array.fromIterable(on), (u): u is AnyFiber => Fiber.isFiber(u))
    : []

/**
 * Names for what a fiber waits on, as `FiberEvent.on` holds them: `<kind>:<what>`, the kind `fiber` (a join: the
 * fibers, `#3` or `#3,#4`), `deferred`, `queue`, `semaphore`, `latch` or `pubsub` (each primitive numbered in the order
 * first seen), or `unknown` (`unknown:external` for I/O, a live timer or a promise; `unknown:pool-<n>`, `unknown:tx`,
 * `unknown:never`, `unknown:other`).
 */
const waitNamer = (): (on: object | undefined) => string => {
  const ids = new WeakMap<object, number>()
  const count = { next: 0 }
  const numberOf = (on: object): number => {
    const known = ids.get(on)
    if (known !== undefined) return known
    ids.set(on, ++count.next)
    return count.next
  }
  return (on) => {
    if (on === undefined) return "unknown:external"
    const fibers = fibersIn(on)
    if (fibers.length > 0) return `fiber:${Array.join(Array.map(fibers, idOf), ",")}`
    if (Array.isArray(on)) return "unknown:tx"
    if (Deferred.isDeferred(on)) return `deferred:${numberOf(on)}`
    if (Queue.isQueue(on)) return `queue:${numberOf(on)}`
    if (PubSub.isPubSub(on) || PubSub.isSubscription(on)) return `pubsub:${numberOf(on)}`
    if (Latch.isLatch(on)) return `latch:${numberOf(on)}`
    if (Semaphore.isSemaphore(on)) return `semaphore:${numberOf(on)}`
    if (Pool.isPool(on)) return `unknown:pool-${numberOf(on)}`
    return on === Effect.never ? "unknown:never" : "unknown:other"
  }
}

/** How a fiber ended, as `FiberEvent.exit` holds it. */
const exitOf = (exit: Exit.Exit<unknown, unknown>): string =>
  Exit.isSuccess(exit) ? "Success" : Cause.hasInterruptsOnly(exit.cause) ? "Interrupt" : "Failure"

/**
 * A supervisor that turns each fiber it sees into `FiberEvent`s for `sink` (when it takes `FIBER`): `start` (with its
 * parent), `block` (with what it waits on) and `unblock`, `end` (with its exit), and `defect` when it died and no
 * fiber was waiting on it. It keeps a `FiberDiagnostics` up to date as it goes, for `watchdog` and for snapshots.
 * Install it with `Effect.withSupervisor` (the fiber that runs the effect and all it forks) or `Supervisor.layer`.
 */
export class FiberTimelineSupervisor implements Supervisor.Supervisor {
  readonly sink: Observe.Sink | undefined
  readonly diagnostics: FiberDiagnostics.FiberDiagnostics
  /** What a fiber waits on, named as its `block` event says. */
  readonly waitOf: (on: object | undefined) => string = waitNamer()
  constructor(sink?: Observe.Sink, diagnostics?: FiberDiagnostics.FiberDiagnostics) {
    this.sink = sink !== undefined && (sink.mask & Observe.FIBER) !== 0 ? sink : undefined
    this.diagnostics = diagnostics ?? FiberDiagnostics.makeUnsafe()
  }
  onStart(fiber: AnyFiber, parent: AnyFiber | undefined): void {
    this.diagnostics.onStart(fiber, parent)
    const sink = this.sink
    if (sink === undefined) return
    sink.emit(
      parent === undefined
        ? { _tag: "FiberEvent", fiber: idOf(fiber), op: "start" }
        : { _tag: "FiberEvent", fiber: idOf(fiber), op: "start", parent: idOf(parent) },
      linkOf(fiber)
    )
  }
  onEnd(fiber: AnyFiber, exit: Exit.Exit<unknown, unknown>): void {
    this.diagnostics.onEnd(fiber, exit)
    const sink = this.sink
    if (sink === undefined) return
    const link = linkOf(fiber)
    sink.emit({ _tag: "FiberEvent", fiber: idOf(fiber), op: "end", exit: exitOf(exit) }, link)
    if (Exit.isFailure(exit) && this.unjoined(fiber, exit.cause)) {
      sink.emit({ _tag: "FiberEvent", fiber: idOf(fiber), op: "defect", exit: defectOf(exit.cause) }, link)
    }
  }
  onBlock(fiber: AnyFiber, blockedOn: object | undefined): void {
    this.diagnostics.onBlock(fiber, blockedOn)
    this.sink?.emit({ _tag: "FiberEvent", fiber: idOf(fiber), op: "block", on: this.waitOf(blockedOn) }, linkOf(fiber))
  }
  onUnblock(fiber: AnyFiber): void {
    this.diagnostics.onUnblock(fiber)
    this.sink?.emit({ _tag: "FiberEvent", fiber: idOf(fiber), op: "unblock" }, linkOf(fiber))
  }
  /** Whether `fiber` died just now with no fiber waiting on it: the diagnostics' latest unjoined defect is its. */
  private unjoined(fiber: AnyFiber, cause: Cause.Cause<unknown>): boolean {
    if (!Cause.hasDies(cause)) return false
    return Option.exists(
      Array.last(FiberDiagnostics.unjoinedDefectsUnsafe(this.diagnostics)),
      (defect) => defect.fiberId === fiber.id && defect.cause === cause
    )
  }
}

// ── The watchdog ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A fiber's state in a snapshot, told apart and matched by tag. */
const { $is: isFiberState, $match: matchFiberState } = Data.taggedEnum<FiberDiagnostics.FiberState>()
/** Whether a fiber is waiting on another fiber, a queue, a latch or the like. */
const isBlocked = isFiberState("Blocked")
/** Whether a fiber is running, not waiting on anything. */
const isRunning = isFiberState("Running")
/** Whether a span is the program's own, rather than one from outside it. */
const isOwnSpan = Data.taggedEnum<Tracer.AnySpan>().$is("Span")

/** A cycle of fibers each joining the next, among the blocked fibers of a snapshot: a deadlock, `#1 -> #2 -> #1`. */
const deadlockIn = (snapshot: ReadonlyArray<FiberDiagnostics.FiberState>): ReadonlyArray<string> | undefined => {
  const blocked = Array.filter(snapshot, isBlocked)
  const graph = Graph.directed<string, undefined>((mutable) => {
    const nodes = new Map<number, Graph.NodeIndex>()
    const nodeOf = (fiber: AnyFiber): Graph.NodeIndex => {
      const known = nodes.get(fiber.id)
      if (known !== undefined) return known
      const made = Graph.addNode(mutable, idOf(fiber))
      nodes.set(fiber.id, made)
      return made
    }
    for (const state of blocked) {
      for (const on of fibersIn(state.blockedOn)) Graph.addEdge(mutable, nodeOf(state.fiber), nodeOf(on), undefined)
    }
    return undefined
  })
  return Option.getOrUndefined(Option.map(
    Graph.findCycle(graph),
    (cycle) => Array.map(cycle.path, (index) => Option.getOrElse(Graph.getNode(graph, index), () => "#?"))
  ))
}

/** A fiber's `Effect.fn` frames, innermost first, and the stack its innermost one was called from. */
const framesOf = (fiber: AnyFiber): { readonly names: string; readonly stack: ReadonlyArray<string> } => {
  const names: Array<string> = []
  const innermost = Context.get(fiber.context, References.CurrentStackFrame)
  for (let frame = innermost; frame !== undefined && names.length < 12; frame = frame.parent) names.push(frame.name)
  const stack = innermost?.stack() ?? ""
  return {
    names: Array.join(names, " < "),
    stack: Array.take(Array.filter(Array.map(String.split(stack, "\n"), String.trim), String.isNonEmpty), 6)
  }
}

/** Every fiber of a stall: its state, what it waits on, its parent, its span and its stack. */
const hangDump = (
  snapshot: ReadonlyArray<FiberDiagnostics.FiberState>,
  ms: number,
  waitOf: (on: object | undefined) => string,
  cycle: ReadonlyArray<string> | undefined
): string => {
  const counts = Array.reduce(
    snapshot,
    { Running: 0, Blocked: 0, Pending: 0 },
    (n, s) => ({ ...n, [s._tag]: n[s._tag] + 1 })
  )
  const lines = Array.flatMap(snapshot, (state) => {
    const span = Context.getOrUndefined(state.fiber.context, Tracer.ParentSpan)
    const { names, stack } = framesOf(state.fiber)
    const on = matchFiberState(state, {
      Blocked: (blocked) => ` on ${waitOf(blocked.blockedOn)}`,
      Pending: () => " on I/O",
      Running: () => ""
    })
    return [
      `${idOf(state.fiber)} ${state._tag}${on}` +
      (state.parent === undefined ? "" : ` (parent ${idOf(state.parent)})`) +
      (span === undefined ? "" : ` in ${isOwnSpan(span) ? span.name : "external"} [${span.spanId}]`) +
      (names === "" ? "" : ` at ${names}`),
      ...Array.map(stack, (line) => `    ${line}`)
    ]
  })
  return Array.join([
    `hang: no fiber started, waited, woke or ended for ${ms}ms (pid ${process.pid}): ${snapshot.length} fibers, ` +
    `${counts.Running} running, ${counts.Blocked} blocked, ${counts.Pending} waiting on I/O`,
    ...(cycle === undefined ? [] : [`deadlock: ${Array.join(cycle, " -> ")}`]),
    ...lines
  ], "\n")
}

/** How a watchdog watches. */
export interface WatchdogOptions {
  /** How long the fibers may go quiet: no fiber starting, waiting, waking or ending. */
  readonly quietFor: Duration.Input
  /** Where `spin` and `deadlock` events go, when it takes `FIBER`. */
  readonly sink?: Observe.Sink | undefined
  /** Told each dump: every fiber, what it waits on, its span and its stack. */
  readonly onDump: (dump: string) => void
}

/**
 * Watches the fibers `watched` sees (`FiberDiagnostics.watch`) for as long as the scope is open. Once none has started,
 * waited, woken or ended for `quietFor`, it tells `onDump` of every fiber and its stack, and tells the sink of each
 * fiber still running (`spin`, `on` the quiet time: it has not yielded to a wait since) and of a cycle of fibers each
 * joining the next (`deadlock`, `on` the cycle). Once a period; another follows only after a fiber stirs. Its check is
 * a timer on the program's own event loop: a stall in synchronous code holds that loop, and goes unseen (this module's
 * note).
 */
export const watchdog = (
  watched: FiberTimelineSupervisor | FiberDiagnostics.FiberDiagnostics,
  options: WatchdogOptions
): Effect.Effect<void, never, Scope.Scope> => {
  const diagnostics = watched instanceof FiberTimelineSupervisor ? watched.diagnostics : watched
  const waitOf = watched instanceof FiberTimelineSupervisor ? watched.waitOf : waitNamer()
  const ms = Duration.toMillis(options.quietFor)
  const sink = options.sink !== undefined && (options.sink.mask & Observe.FIBER) !== 0 ? options.sink : undefined
  return FiberDiagnostics.watch(diagnostics, {
    quietFor: options.quietFor,
    onStall: (snapshot) => {
      const cycle = deadlockIn(snapshot)
      if (sink !== undefined) {
        for (const state of snapshot) {
          if (!isRunning(state)) continue
          sink.emit({ _tag: "FiberEvent", fiber: idOf(state.fiber), op: "spin", on: `${ms}ms` }, linkOf(state.fiber))
        }
        if (cycle !== undefined && cycle[0] !== undefined) {
          sink.emit({ _tag: "FiberEvent", fiber: cycle[0], op: "deadlock", on: Array.join(cycle, " -> ") })
        }
      }
      options.onDump(hangDump(snapshot, ms, waitOf, cycle))
    }
  })
}

/** The most hang dumps written in a minute: a program that keeps stalling says so, without filling the disk. */
export const HANG_DUMPS = 3

/** A minute, in milliseconds: the window `HANG_DUMPS` counts in. */
const MINUTE = 60_000

/**
 * A sliding window: told the time (ms), whether one more is admitted, at most `limit` in any `windowMs`. It keeps the
 * times of the last `limit` admitted and nothing more, and runs nothing in the background.
 */
export const slidingWindow = (limit: number, windowMs: number): (now: number) => boolean => {
  const last = Array.makeBy(Math.max(1, Math.floor(limit)), () => -Infinity)
  const oldest = { at: 0 }
  return (now) => {
    if (now - (last[oldest.at] ?? -Infinity) < windowMs) return false
    last[oldest.at] = now
    oldest.at = (oldest.at + 1) % last.length
    return true
  }
}

/**
 * Each dump on stderr and added to `file`, at most `HANG_DUMPS` a minute (`slidingWindow`), written by `run`: one at a
 * time, in the order told, each admitted, said and written before the next.
 */
export const hangDumper = (file: string, run: Run): (dump: string) => void => {
  const admits = slidingWindow(HANG_DUMPS, MINUTE)
  const one = Semaphore.makeUnsafe(1)
  return (dump) => {
    run(
      Effect.clockWith((clock) =>
        admits(clock.currentTimeMillisUnsafe())
          ? Effect.andThen(Console.error(dump), writeOut(file, `${dump}\n\n`))
          : Console.error(`hang: more than ${HANG_DUMPS} in a minute, not dumped`)
      ).pipe(
        Effect.catchCause((cause) => Console.error(`hang: not written to ${file}: ${Cause.pretty(cause)}`)),
        one.withPermits(1),
        Observe.without
      )
    )
  }
}
