/** ELK behind a worker the host hands over, with elkjs's own API and its stand-in for a worker. */
import { describe, expect, it } from "@effect/vitest"
import * as Elk from "effect-diagram/Elk"
import * as Solver from "effect-diagram/Solver"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

const request: Solver.Request = {
  kind: "layered",
  spacing: { node: 32, rank: 48, edge: 16 },
  direction: "TB",
  nodes: [
    { id: "a", width: 100, height: 50 },
    { id: "b", width: 60, height: 30, group: "g" },
    { id: "c", width: 60, height: 30, group: "g" }
  ],
  edges: [
    { id: "ab", from: "a", to: "b", label: { width: 20, height: 10 } },
    { id: "bc", from: "b", to: "c" }
  ],
  groups: [{ id: "g", padding: 16, label: { width: 150, height: 14 } }],
  rules: [{ _tag: "Port", lines: ["ab"], end: "from", side: "after" }]
}

/** elkjs's API over its in-thread worker, as a host would hand over a real one (the fake has no `terminate`). */
const worker = Elk.ElkWorker.of({
  connect: Effect.acquireRelease(
    Effect.map(
      Effect.promise(() => Promise.all([import("elkjs/lib/elk-api.js"), import("elkjs/lib/elk-worker.min.js")])),
      ([api, fake]) =>
        new api.default({ workerFactory: (url) => Object.assign(new fake.Worker(url), { terminate: () => undefined }) })
    ),
    (elk) => Effect.sync(() => elk.terminateWorker())
  )
})

describe("Elk.layerElkWorker", () => {
  it.effect("lays a compound graph out behind elkjs's own worker", () =>
    Effect.gen(function*() {
      const { groups, x, y } = yield* Solver.solve(request)
      expect([x.length, y.length, groups.length]).toEqual([3, 3, 4])
      expect(Array.every([...x, ...y, ...groups], Number.isFinite)).toBe(true)
    }).pipe(Effect.provide(Layer.provide(Elk.layerElkWorker, Layer.succeed(Elk.ElkWorker, worker)))))
})
