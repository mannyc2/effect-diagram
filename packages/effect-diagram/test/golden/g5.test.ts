/**
 * Golden program 5 (spec 08 §2): a provider swapped in about ten lines, input-driven routing and a call-time plan. The
 * program is the spec's text; `renderViaExternalEngine`, which the spec declares, is a recorder here, and the host
 * hands over the worker ELK runs behind (`Elk.ElkWorker`) as a spy.
 */
import { describe, expect, it } from "@effect/vitest"
import * as Diagram from "effect-diagram/Diagram"
import * as Elk from "effect-diagram/Elk"
import * as Layers from "effect-diagram/Layers"
import * as Layout from "effect-diagram/Layout"
import * as Png from "effect-diagram/Png"
import * as Flowchart from "effect-diagram/types/flowchart"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as ExecutionPlan from "effect/ExecutionPlan"
import * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"

// ── The program, as spec 08 writes it ─────────────────────────────────────────

// 1. Swapping a provider in ~10 LOC (e.g., custom Sharp or remote rasterizer)
const layerCustomPng: Layer.Layer<Png.Rasterizer> = Layer.succeed(
  Png.Rasterizer,
  Png.Rasterizer.of({
    rasterize: (svg, { scale }) =>
      Effect.tryPromise({
        try: () => renderViaExternalEngine(svg, scale),
        catch: (cause) => new Png.PngError({ reason: "ExternalFailed", cause })
      })
  })
)

// 2. Input-driven routing (`Layout.route`, NOT ExecutionPlan! `S6`: accepts Layers directly)
const smartSolverLayer = Layout.route(
  [{ when: (req) => req.nodes.length > 40, layer: Elk.layerElkWorker }],
  Layout.layerBuiltins
)

// 3. Call-time retry/fallback on transient solver failure (honest ExecutionPlan)
const resilientPlan = ExecutionPlan.make(
  { provide: Elk.layerElkWorker, attempts: 2 },
  { provide: Layout.layerBuiltins }
)

export const drawAndExport = (model: Flowchart.Model_) =>
  Diagram.draw(Flowchart.Flowchart, model).pipe(
    Effect.withExecutionPlan(resilientPlan),
    Effect.flatMap((drawn) => Png.write(drawn.scene, { scale: 2 })),
    Effect.provide([Layers.headless, layerCustomPng])
  )

export { smartSolverLayer }

// ── The host's side: the external engine and ELK's worker, both watched ───────

/** What the external engine returned: the program must hand back these very bytes. */
const ENGINE_BYTES = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7)
/** Each call of the external engine, in order. */
const engineCalls: Array<{ readonly svg: string; readonly scale: number }> = []
/** Rejections the external engine gives, one a call, before it gives `ENGINE_BYTES` again. */
const engineRejects: Array<Error> = []

/** The spec's `declare function`: the user's engine, here a recorder that returns `ENGINE_BYTES`. */
function renderViaExternalEngine(svg: string, scale: number): Promise<Uint8Array> {
  engineCalls.push({ svg, scale })
  const rejected = engineRejects.shift()
  return rejected === undefined ? Promise.resolve(ENGINE_BYTES) : Promise.reject(rejected)
}

/** How many nodes each graph ELK was asked to lay out held, and how many times the worker was connected. */
const elkGraphs: Array<number> = []
const connected: Array<true> = []

const nodesOf = (graph: unknown): number =>
  Predicate.hasProperty(graph, "children") && Array.isArray(graph.children) ? graph.children.length : 0

/** The host's ELK worker: elkjs's bundled build in process, every graph it is handed counted before it is laid out. */
const spyWorker = Layer.succeed(
  Elk.ElkWorker,
  Elk.ElkWorker.of({
    connect: Effect.map(Effect.promise(() => import("elkjs/lib/elk.bundled.js")), (module) => {
      connected.push(true)
      const elk = new module.default()
      return {
        layout: (graph: unknown) => {
          elkGraphs.push(nodesOf(graph))
          return elk.layout(graph as Parameters<typeof elk.layout>[0])
        }
      }
    })
  })
)

/** 41 steps in a chain: one more than `smartSolverLayer`'s threshold, so its rule sends the model to ELK. */
const model41: Flowchart.Model_ = {
  nodes: Array.makeBy(41, (i) => ({ id: `s${i}`, label: `Step ${i}` })),
  edges: Array.makeBy(40, (i) => ({ from: `s${i}`, to: `s${i + 1}` }))
}

describe("golden program 5: a provider swapped in ten lines", () => {
  it.effect("the PNG is exactly the bytes the custom rasterizer returned, asked for at scale 2", () =>
    Effect.gen(function*() {
      const [calls, connects] = [engineCalls.length, connected.length]
      const png = yield* drawAndExport(model41).pipe(Effect.provide(spyWorker))
      expect(png).toBe(ENGINE_BYTES)
      expect(engineCalls.length - calls).toBe(1)
      expect(engineCalls.at(-1)?.scale).toBe(2)
      expect(engineCalls.at(-1)?.svg).toMatch(/^<svg /)
      // The plan's first step built: ELK was connected through the host's worker, so the spy below is in place.
      expect(connected.length - connects).toBe(1)
    }))

  it.effect("an engine that rejects fails the program with a PngError that keeps the rejection as its cause", () =>
    Effect.gen(function*() {
      const down = new Error("the engine is down")
      engineRejects.push(down)
      const error = yield* Effect.flip(drawAndExport(model41).pipe(Effect.provide(spyWorker)))
      expect(error).toBeInstanceOf(Png.PngError)
      expect(error).toMatchObject({ reason: "ExternalFailed", cause: down })
    }))

  // Fails until M4: `Diagram.draw` never reads `Solver.Solver` from context (it runs its own 32-round loop in
  // core's draw.ts), so the plan's ELK solver is built and never asked. FINISH.md M4 "Solver wiring" turns this green;
  // flip it to `it.effect` then.
  it.effect.fails("a spy solver sees the 41-node model", () =>
    Effect.gen(function*() {
      const asked = elkGraphs.length
      yield* drawAndExport(model41).pipe(Effect.provide(spyWorker))
      expect(Array.drop(elkGraphs, asked)).toContain(41)
    }))
})
