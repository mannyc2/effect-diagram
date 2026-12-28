import * as Layout from "@effect-diagram/layout/Layout"
import * as Solver from "@effect-diagram/layout/Solver"
import { describe, expect, it } from "@effect/vitest"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import { box, end } from "./fixtures.ts"

/** a above b, the line between them asked to leave by a's right side and to arrive at b's left. */
const request = (rules: ReadonlyArray<Layout.Asked>, kind = "layered"): Solver.Request => ({
  kind,
  spacing: { node: 32, rank: 48, edge: 16 },
  direction: "TB",
  nodes: [{ id: "a", width: 80, height: 40 }, { id: "b", width: 80, height: 40 }],
  edges: [{ id: "ab", from: "a", to: "b" }],
  groups: [],
  rules
})
const SIDES: ReadonlyArray<Layout.Asked> = [
  { _tag: "Port", lines: ["ab"], end: "from", side: "right" },
  { _tag: "Port", lines: ["ab"], end: "to", side: "left" }
]
/** Every rule a placement says it did not keep, by tag, and every problem by its code. */
const missed = (placed: Solver.Placed) => [
  ...Array.map(placed.unmet, (r) => r._tag),
  ...Array.map(placed.problems ?? [], (p) => p.code)
]

describe("ports in a solver's placement", () => {
  it.effect("an engine that keeps Port says so, and each line meets its nodes on the sides asked for", () =>
    Effect.gen(function*() {
      expect((yield* Solver.Solver).capabilities.honours.has("Port")).toBe(true)
      const asked = request(SIDES)
      const placed = yield* Solver.solve(asked)
      expect(missed(placed)).toEqual([])
      const a = box(asked, placed, "a")
      const b = box(asked, placed, "b")
      expect(end(placed, asked, "ab")[0]).toBeCloseTo(a.x + a.width, 6)
      expect(end(placed, asked, "ab", true)[0]).toBeCloseTo(b.x, 6)
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("a line no rule names meets its nodes wherever the engine chose", () =>
    Effect.gen(function*() {
      const placed = yield* Solver.solve(request([]))
      expect(missed(placed)).toEqual([])
      expect(placed.routes[0]?.length ?? 0).toBeGreaterThanOrEqual(8)
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("an engine that keeps no Port side reports it", () =>
    Effect.gen(function*() {
      expect(missed(yield* Solver.solve(request(SIDES, "stress")))).toContain("unhonored")
      // A free port asks for no side, so there is nothing to miss.
      const free = Array.map(SIDES, (r) => ({ ...r, port: "p", free: true }))
      expect(missed(yield* Solver.solve(request(free, "stress")))).toEqual([])
    }).pipe(Effect.provide(Layout.layerEngine(Layout.stress))))

  it.effect("the engines keep a port's side, not its offset: a line's end off its offset is unmet", () =>
    Effect.gen(function*() {
      // 10 px down a's right side: the engine brings the line out where it routes it, not there.
      const asked = request([{ _tag: "Port", lines: ["ab"], end: "from", side: "right", offset: 10 }])
      const placed = yield* Solver.solve(asked)
      expect(end(placed, asked, "ab")[1]).not.toBeCloseTo(box(asked, placed, "a").y + 10, 6)
      expect(missed(placed)).toEqual(["Port"])
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))

  it.effect("groups inside one another fail as a Cycle naming them, where they were drawn nested", () =>
    Effect.gen(function*() {
      const grouped = (groups: ReadonlyArray<{ readonly id: string; readonly parent?: string }>): Solver.Request => ({
        ...request([]),
        groups: Array.map(groups, (g) => ({ ...g, padding: 16 }))
      })
      const cycle = yield* Effect.flip(Solver.solve(grouped([
        { id: "d", parent: "b" },
        { id: "b", parent: "c" },
        { id: "c", parent: "b" }
      ])))
      // b's parent is c and c's is b: b is the first group inside itself; d is only inside the cycle.
      expect([cycle.reason, cycle.node, cycle.owners]).toEqual(["Cycle", "b", ["b", "c"]])
      const own = yield* Effect.flip(Solver.solve(grouped([{ id: "a", parent: "a" }])))
      expect([own.reason, own.node, own.owners]).toEqual(["Cycle", "a", ["a"]])
    }).pipe(Effect.provide(Layout.layerEngine(Layout.layered))))
})
