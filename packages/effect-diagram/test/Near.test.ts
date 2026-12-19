/**
 * `DrawOptions.previous`, the last scene of a diagram, so an edit moves only what it must: the graph kit builds
 * `Graph.previous` from it for the attempt that drew it, the layered and stress engines start from it, and a board's
 * edit keeps the parts it leaves alone where they were. A drawing given its own scene is drawn the same: the
 * `nearStill` law, which every type passes with its laws.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Kernel from "effect-diagram/Kernel"
import * as Layout from "effect-diagram/Layout"
import * as Patch from "effect-diagram/Patch"
import type * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import { Flowchart } from "effect-diagram/types/flowchart"
import type { Model_ as FlowModel } from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import type * as Scope from "effect/Scope"

const SPACING: Layout.Spacing = { node: 24, rank: 48, edge: 12 }
const box = (id: string) => ({ id, width: 60, height: 30 })
const line = (from: string, to: string) => ({ id: `${from}${to}`, from, to })
const graph = (nodes: ReadonlyArray<string>, edges: ReadonlyArray<readonly [string, string]>): Layout.Graph => ({
  direction: "TB",
  nodes: Array.map(nodes, box),
  edges: Array.map(edges, ([a, b]) => line(a, b)),
  groups: [],
  rules: []
})
const place = (engine: Layout.Engine, g: Layout.Graph) => engine.run(g, SPACING)
/** Each node's centre in a placement, by id. */
const centres = (g: Layout.Graph, placed: Layout.Placed) =>
  new Map(Array.map(g.nodes, (n, i) => [n.id, { x: placed.x[i] ?? NaN, y: placed.y[i] ?? NaN }]))
const x = (g: Layout.Graph, placed: Layout.Placed, id: string) => centres(g, placed).get(id)?.x ?? NaN
/** The most any of `ids` moved between two placements' centres. */
const most = (a: ReadonlyMap<string, Scene.Point>, b: ReadonlyMap<string, Scene.Point>, ids: ReadonlyArray<string>) =>
  Number.ReducerMax.combineAll(
    Array.map(
      ids,
      (id) => Math.hypot((b.get(id)?.x ?? NaN) - (a.get(id)?.x ?? NaN), (b.get(id)?.y ?? 0) - (a.get(id)?.y ?? 0))
    )
  )

describe("the graph kit's Graph.previous", () => {
  /** A flowchart drawn with a layered engine that writes down each graph it is given and what it placed. */
  const watched = () => {
    const seen: Array<{ readonly graph: Layout.Graph; readonly placed: Layout.Placed }> = []
    const spy: Layout.Engine = {
      ...Layout.layered,
      resumable: undefined,
      run: (g, spacing) =>
        Effect.map(Layout.layered.run(g, spacing), (placed) => {
          seen.push({ graph: g, placed })
          return placed
        })
    }
    const { drawing, forms, lint, name } = Flowchart
    return {
      seen,
      draw: (model: typeof Flowchart.schema.Type, options?: Diagram.DrawOptions) =>
        Diagram.draw({ name, drawing, forms, lint, engines: [spy, ...Flowchart.engines] }, model, options)
    }
  }
  const model = {
    nodes: Array.map(["a", "b", "c", "d"], (id) => ({ id, label: `Step ${id}`, ...(id < "c" ? { group: "g" } : {}) })),
    edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "d" }],
    groups: [{ id: "g", label: "Group" }],
    layout: { rules: [{ _tag: "Nudge", targets: ["d"], dx: 1 }] }
  } as unknown as FlowModel

  it.effect("holds each node's and group's centre in the last scene, in the engine's coordinates, but a nudged node's", () =>
    Effect.gen(function*() {
      const first = watched()
      const { scene } = yield* first.draw(model, { width: 1440 })
      expect(Array.map(first.seen, (s) => s.graph.previous)).toEqual([undefined])
      const drew = first.seen[0]
      if (drew === undefined) throw new Error("no layout")
      const again = watched()
      yield* again.draw(model, { width: 1440, previous: scene })
      const previous = again.seen[0]?.graph.previous
      expect([...previous?.keys() ?? []].sort()).toEqual(["groups/g", "nodes/a", "nodes/b", "nodes/c"])
      for (const [id, at] of centres(drew.graph, drew.placed)) {
        if (id === "nodes/d") continue
        expect(previous?.get(id)?.x, id).toBeCloseTo(at.x, 6)
        expect(previous?.get(id)?.y, id).toBeCloseTo(at.y, 6)
      }
      const [gx = 0, gy = 0, gw = 0, gh = 0] = drew.placed.groups
      expect(previous?.get("groups/g")?.x).toBeCloseTo(gx + gw / 2, 6)
      expect(previous?.get("groups/g")?.y).toBeCloseTo(gy + gh / 2, 6)
    }).pipe(Effect.provide(Testing.fixedText())))

  it.effect("holds none when the last scene was drawn in another form", () =>
    Effect.gen(function*() {
      const narrow = (yield* Diagram.draw(Flowchart, model, { width: 1440, layout: { forms: ["narrow"] } })).scene
      expect(narrow.fit.form).toBe("narrow")
      const again = watched()
      const wide = yield* again.draw(model, { width: 1440, previous: narrow })
      expect(wide.scene.fit.form).toBe("wide")
      expect(again.seen.length).toBeGreaterThan(0)
      expect(Array.map(again.seen, (s) => s.graph.previous)).toEqual(Array.map(again.seen, () => undefined))
    }).pipe(Effect.provide(Testing.fixedText())))
})

describe("the layered engine near the last scene", () => {
  const fork = graph(["r", "a", "b"], [["r", "a"], ["r", "b"]])

  it.effect("keeps the last scene's order within a rank where the fresh one breaks it", () =>
    Effect.gen(function*() {
      const fresh = yield* place(Layout.layered, fork)
      expect(x(fork, fresh, "a")).toBeLessThan(x(fork, fresh, "b"))
      const previous = new Map([["r", { x: 50, y: 15 }], ["a", { x: 120, y: 93 }], ["b", { x: 30, y: 93 }]])
      const near = yield* place(Layout.layered, { ...fork, previous })
      expect(x(fork, near, "b")).toBeLessThan(x(fork, near, "a"))
      expect(centres(fork, near).get("a")?.y).toBe(centres(fork, fresh).get("a")?.y)
    }))

  it.effect("keeps a sweep's order that crosses less than the last scene's", () =>
    Effect.gen(function*() {
      const two = graph(["p", "q", "a", "b"], [["p", "a"], ["q", "b"]])
      // The last scene crossed its lines: p left of q, a right of b.
      const previous = new Map([
        ["p", { x: 0, y: 0 }],
        ["q", { x: 100, y: 0 }],
        ["a", { x: 100, y: 80 }],
        ["b", { x: 0, y: 80 }]
      ])
      const near = yield* place(Layout.layered, { ...two, previous })
      expect(x(two, near, "p") < x(two, near, "q")).toBe(x(two, near, "a") < x(two, near, "b"))
    }))

  it.effect("pulls a node toward its old place across the flow, below pins", () =>
    Effect.gen(function*() {
      const join = graph(["a", "b", "c"], [["a", "c"], ["b", "c"]])
      const fresh = yield* place(Layout.layered, join)
      expect(x(join, fresh, "c")).toBeGreaterThan(x(join, fresh, "a"))
      expect(x(join, fresh, "c")).toBeLessThan(x(join, fresh, "b"))
      // c sat well right of b.
      const previous = new Map([["a", { x: 30, y: 15 }], ["b", { x: 114, y: 15 }], ["c", { x: 300, y: 93 }]])
      const near = yield* place(Layout.layered, { ...join, previous })
      expect(x(join, near, "c") - x(join, near, "b")).toBeGreaterThan(150)
      const pinned = yield* place(Layout.layered, { ...join, previous, rules: [{ _tag: "Pin", part: "c", x: 72 }] })
      expect(x(join, pinned, "c")).toBeCloseTo(72)
    }))

  it.effect("places a graph given its own placement the same", () =>
    Effect.gen(function*() {
      const g = graph(["a", "b", "c", "d", "e"], [["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"], ["a", "e"], [
        "e",
        "d"
      ]])
      const fresh = yield* place(Layout.layered, g)
      expect(yield* place(Layout.layered, { ...g, previous: centres(g, fresh) })).toEqual(fresh)
    }))

  it.effect("counts the passes that pull toward the last scene as plain passes: the pull is no work", () =>
    Effect.gen(function*() {
      const ids = ["a", "b", "c", "d", "e", "f", "g", "h"]
      const chain = graph(ids, Array.map(ids.slice(1), (id, i) => [ids[i] ?? "a", id] as const))
      // One node sat far off the column, so the fresh placement does not hold the last scene and the pull runs.
      const previous = new Map(Array.map(ids, (id, i) => [id, { x: id === "e" ? 300 : 30, y: 15 + 78 * i }]))
      const units = (g: Layout.Graph) => {
        const meter = { units: 0 }
        return Layout.layered.run(g, SPACING).pipe(
          Effect.provideService(Kernel.Budget, { ...Kernel.limits(), meter }),
          Effect.map(() => meter.units)
        )
      }
      expect(x(chain, yield* place(Layout.layered, { ...chain, previous }), "e")).toBeGreaterThan(
        x(chain, yield* place(Layout.layered, chain), "e")
      )
      expect(yield* units({ ...chain, previous })).toBeLessThan(3 * (yield* units(chain)))
    }))
})

describe("the stress engine near the last scene", () => {
  const ring = ["a", "b", "c", "d", "e", "f"]
  const edges = Array.map(ring, (id, i) => [id, ring[(i + 1) % ring.length] ?? "a"] as const)

  it.effect("starts each part where it was, so a new part moves the rest less than a fresh drawing", () =>
    Effect.gen(function*() {
      const before = graph(ring, edges)
      const was = centres(before, yield* place(Layout.stress, before))
      const after = graph([...ring, "g"], [...edges, ["a", "g"]])
      const fresh = centres(after, yield* place(Layout.stress, after))
      const near = centres(after, yield* place(Layout.stress, { ...after, previous: was }))
      expect(most(was, near, ring)).toBeLessThan(most(was, fresh, ring) / 2)
    }))

  it.effect("places a graph given its own placement the same", () =>
    Effect.gen(function*() {
      const g = graph(ring, edges)
      const fresh = yield* place(Layout.stress, g)
      expect(yield* place(Layout.stress, { ...g, previous: centres(g, fresh) })).toEqual(fresh)
    }))
})

describe("a board's edit", () => {
  const scoped = <A, E>(f: Effect.Effect<A, E, Scope.Scope | Text.TextMetrics>) =>
    f.pipe(Effect.scoped, Effect.provide(Testing.fixedText()))
  const nodes = Array.map(["a", "b", "c", "d", "e", "f"], (id) => ({ id, label: `Step ${id}` }))
  const before = {
    nodes,
    edges: Array.map(
      [["a", "b"], ["a", "c"], ["b", "d"], ["c", "d"], ["d", "e"], ["c", "f"]],
      ([from, to]) => ({ from, to })
    )
  } as unknown as FlowModel
  const after = {
    ...before,
    nodes: [...before.nodes, { id: "y", label: "Step y" }],
    edges: [...before.edges, { from: "a", to: "y" }]
  } as FlowModel
  const at = (scene: Scene.Scene) =>
    new Map(Array.map(nodes, (n) => [n.id, scene.points[`nodes/${n.id}`] ?? { x: 0, y: 0 }]))

  it.effect("keeps the parts it leaves alone where they were", () =>
    scoped(Effect.gen(function*() {
      const s = yield* Testing.TestSession.make(Flowchart)(before, { animate: false, width: 1440 })
      const was = at((yield* s.state).scene)
      yield* s.board.edit(Patch.diff(Flowchart)(before, after))
      const near = at((yield* s.state).scene)
      const fresh = at((yield* Diagram.draw(Flowchart, after, { width: 1440 })).scene)
      const ids = Array.map(nodes, (n) => n.id)
      expect(most(was, fresh, ids)).toBeGreaterThan(10)
      expect(most(was, near, ids)).toBeLessThan(1)
    })))
})
