import type * as Observe from "@effect-diagram/doc/Observe"
import { describe, expect, it } from "@effect/vitest"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Graph from "effect/Graph"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Fibers from "../../src/dev/fibers.ts"

type Op = Extract<Observe.Event, { readonly _tag: "FiberEvent" }>["op"]

/** Fiber events at the times given, numbered in order. */
const recording = (
  events: ReadonlyArray<
    readonly [
      at: number,
      fiber: string,
      op: Op,
      rest?: { readonly on?: string; readonly parent?: string; readonly exit?: string }
    ]
  >
): ReadonlyArray<Observe.Entry> =>
  Array.map(events, ([at, fiber, op, rest], seq) => ({ seq, at, event: { _tag: "FiberEvent", fiber, op, ...rest } }))

/** A graph's edges as `from -> to`. */
const edgesOf = (graph: Graph.DirectedGraph<string, string>): ReadonlyArray<string> =>
  Array.map(
    [...Graph.values(Graph.edges(graph))],
    (edge) =>
      `${Option.getOrElse(Graph.getNode(graph, edge.source), () => "?")} -> ${
        Option.getOrElse(Graph.getNode(graph, edge.target), () => "?")
      }`
  )

describe("deadlocks", () => {
  const twoFiberCycle = recording([
    [0, "#1", "start"],
    [0, "#2", "start", { parent: "#1" }],
    [10, "#1", "block", { on: "fiber:#2" }],
    [20, "#2", "block", { on: "fiber:#1" }]
  ])

  it("finds two fibers each joining the other", () => {
    expect(Fibers.deadlocks(twoFiberCycle)).toEqual([["#1", "#2"]])
    const graph = Fibers.waitGraph(twoFiberCycle)
    expect(edgesOf(graph)).toEqual(["#1 -> #2", "#2 -> #1"])
    expect(Option.isSome(Graph.findCycle(graph))).toBe(true)
    expect(Fibers.fiberReport(twoFiberCycle).deadlocks).toEqual([["#1", "#2"]])
  })

  it("finds none when the joins were never open at the same time", () => {
    const apart = recording([
      [10, "#1", "block", { on: "fiber:#2" }],
      [15, "#1", "unblock"],
      [20, "#2", "block", { on: "fiber:#1" }]
    ])
    expect(Fibers.deadlocks(apart)).toEqual([])
    expect(edgesOf(Fibers.waitGraph(apart, 12))).toEqual(["#1 -> #2"])
    expect(edgesOf(Fibers.waitGraph(apart))).toEqual(["#2 -> #1"])
    // A fiber that ends, or turns to wait on something else, joins nothing any more.
    const moved = recording([
      [10, "#1", "block", { on: "fiber:#2" }],
      [12, "#1", "block", { on: "sleep:5ms" }],
      [20, "#2", "block", { on: "fiber:#1" }]
    ])
    expect(Fibers.deadlocks(moved)).toEqual([])
  })

  it("tells a cycle from its least fiber, once, and takes the host's own deadlock events", () => {
    const three = recording([
      [1, "#10", "block", { on: "fiber:#2" }],
      [2, "#3", "block", { on: "fiber:#10" }],
      [3, "#2", "block", { on: "fiber:#3" }],
      [4, "#9", "deadlock", { on: "#7 -> #5 -> #7" }],
      [5, "#2", "deadlock", { on: "#2 -> #3 -> #10 -> #2" }],
      [6, "#4", "block", { on: "fiber:#4" }]
    ])
    expect(Fibers.deadlocks(three)).toEqual([["#2", "#3", "#10"], ["#5", "#7"], ["#4"]])
  })

  it("finds a join on two fibers that one of them joins back (Fiber.joinAll)", () => {
    // #1 joins #2 and #3 at once (`fiber:#2,#3`); #3 ends, and #2 joins #1. Read as one fiber "#2,#3", the join
    // closed no cycle.
    const joinAll = recording([
      [0, "#1", "start"],
      [0, "#2", "start", { parent: "#1" }],
      [0, "#3", "start", { parent: "#1" }],
      [10, "#1", "block", { on: "fiber:#2,#3" }],
      [20, "#3", "end", { exit: "Success" }],
      [30, "#2", "block", { on: "fiber:#1" }]
    ])
    expect(Fibers.deadlocks(joinAll)).toEqual([["#1", "#2"]])
    expect(edgesOf(Fibers.waitGraph(joinAll))).toEqual(["#1 -> #2", "#1 -> #3", "#2 -> #1"])
    expect(Fibers.fiberReport(joinAll).deadlocks).toEqual([["#1", "#2"]])
  })

  it("finds every elementary cycle three fibers' joins make, when the last join closes them", () => {
    // #1 joins #2 and #3, #2 joins #3, and #3 joins #1: the cycles through #3 are #3 -> #1 -> #2 -> #3 and
    // #3 -> #1 -> #3, each told from its least fiber.
    const three = recording([
      [10, "#1", "block", { on: "fiber:#2,#3" }],
      [20, "#2", "block", { on: "fiber:#3" }],
      [30, "#3", "block", { on: "fiber:#1" }]
    ])
    expect(Fibers.deadlocks(three)).toEqual([["#1", "#2", "#3"], ["#1", "#3"]])
    expect(edgesOf(Fibers.waitGraph(three, 25))).toEqual(["#1 -> #2", "#1 -> #3", "#2 -> #3"])
  })

  it("reads the ids of merged processes' fibers, `<pid>:#<n>`, and orders them by process", () => {
    const merged = recording([
      [10, "123:#1", "block", { on: "fiber:123:#2,123:#3" }],
      [20, "123:#2", "block", { on: "fiber:123:#1" }],
      [30, "123:#4", "block", { on: "fiber:45:#9" }],
      [40, "45:#9", "block", { on: "fiber:123:#4" }]
    ])
    expect(Fibers.deadlocks(merged)).toEqual([["123:#1", "123:#2"], ["45:#9", "123:#4"]])
  })
})

describe("fiberReport", () => {
  /**
   * #1 sleeps 10..30 and joins #2 40..60, when #2 ends; it then waits on a deferred from 70 to the recording's end at
   * 100. #2, forked by #1, waits on a queue 15..50. #3 spins twice, and #4 dies with no one to join it.
   */
  const entries = [
    ...recording([
      [0, "#1", "start"],
      [0, "#2", "start", { parent: "#1" }],
      [10, "#1", "block", { on: "sleep:100ms" }],
      [15, "#2", "block", { on: "queue:jobs" }],
      [30, "#1", "unblock"],
      [40, "#1", "block", { on: "fiber:#2" }],
      [50, "#2", "unblock"],
      [60, "#2", "end", { exit: "Success" }],
      [60, "#1", "unblock"],
      [70, "#1", "block", { on: "deferred:ready" }],
      [75, "#3", "start", { parent: "#1" }],
      [80, "#3", "spin", { on: "12.5ms" }],
      [85, "#3", "spin", { on: "30ms" }],
      [90, "#4", "defect", { exit: "boom" }]
    ]),
    { seq: 14, at: 100, event: { _tag: "LogLine", level: "Info", message: "last" } } satisfies Observe.Entry
  ]
  const report = Fibers.fiberReport(entries)

  it("gives each fiber its life and its waits", () => {
    expect(report.fibers).toEqual([
      { fiber: "#1", start: 0, blockedMs: 70, blocks: 3, spins: 0 },
      { fiber: "#2", parent: "#1", start: 0, end: 60, ms: 60, exit: "Success", blockedMs: 35, blocks: 1, spins: 0 },
      { fiber: "#3", parent: "#1", start: 75, blockedMs: 0, blocks: 0, spins: 2 },
      { fiber: "#4", start: 90, blockedMs: 0, blocks: 0, spins: 0 }
    ])
    expect(report.leaked).toEqual(["#1", "#3"])
    expect(report.unjoinedDefects).toEqual([{ fiber: "#4", message: "boom" }])
    expect(report.starving).toEqual([{ fiber: "#3", spins: 2, longestMs: 30 }])
    expect(report.deadlocks).toEqual([])
  })

  it("breaks the waits down by kind, summing to the fibers' blocked time", () => {
    expect(report.waits).toEqual([
      { kind: "queue", waits: 1, ms: 35, maxMs: 35 },
      { kind: "deferred", waits: 1, ms: 30, maxMs: 30 },
      { kind: "fiber", waits: 1, ms: 20, maxMs: 20 },
      { kind: "sleep", waits: 1, ms: 20, maxMs: 20 }
    ])
    expect(Number.sumAll(Array.map(report.waits, (w) => w.ms))).toBe(
      Number.sumAll(Array.map(report.fibers, (f) => f.blockedMs))
    )
  })

  const ops: ReadonlyArray<Op> = ["block", "unblock", "end", "start"]
  const kinds = ["fiber:#1", "sleep", "queue:q", "semaphore:s", "", "latch"]
  const histories = Arbitrary.array(
    Arbitrary.all([
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 4 }))),
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 }))),
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 5 }))),
      Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 50 })))
    ]),
    { maxLength: 60 }
  )

  it.effect("counts every wait once: the kinds' waits and times sum to the fibers' blocks and blocked time", () =>
    Effect.gen(function*() {
      const result = yield* Arbitrary.checkEffect(histories, (steps) => {
        let at = 0
        const made = recording(Array.map(steps, ([fiber, op, kind, dt]) => {
          at += dt
          return [at, `#${fiber}`, ops[op] ?? "block", { on: kinds[kind] ?? "" }] as const
        }))
        const r = Fibers.fiberReport(made)
        const sum = <A>(xs: ReadonlyArray<A>, f: (a: A) => number) => Number.sumAll(Array.map(xs, f))
        return Math.abs(sum(r.waits, (w) => w.ms) - sum(r.fibers, (f) => f.blockedMs)) < 1e-9 &&
          sum(r.waits, (w) => w.waits) === sum(r.fibers, (f) => f.blocks) &&
          Array.every(r.waits, (w) => w.maxMs <= w.ms && w.ms >= 0)
      }, { seed: 23, runs: 300 })
      expect(result._tag).toBe("Passed")
    }))
})
