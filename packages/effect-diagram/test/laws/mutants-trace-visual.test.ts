/**
 * The geometry laws (`traceOnBoundary`, `traceAffine`, `traceTotal`, `indexAgrees`) and the Visual laws each fail on a
 * mutant planted in what they check: `Scene.trace` and `Scene.index`, and `Visual`'s `prepare`, `evaluate`,
 * `withRelations` and `localize`. Each module is mocked to itself, but for the one mutant a test names (`mutant.on`),
 * planted only while that law runs; the law holds first on the module as it is, with the same options. Each logs its
 * counterexample's message, as `mutants.test.ts` does.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as SceneT from "effect-diagram/Scene"
import type * as Solver from "effect-diagram/Solver"
import * as Testing from "effect-diagram/testing"
import type * as Text from "effect-diagram/Text"
import type * as Visual from "effect-diagram/Visual"
import * as Effect from "effect/Effect"
import type * as OptionT from "effect/Option"
import { vi } from "vitest"

/** The mutant planted, by name: none when empty. */
const mutant = vi.hoisted(() => ({ on: "" }))

vi.mock(import("@effect-diagram/scene/Scene"), async (importOriginal) => {
  const real = await importOriginal()
  const { dual } = await import("effect/Function")
  const Array = await import("effect/Array")
  const Option = await import("effect/Option")
  type TraceOptions = Parameters<typeof real.trace>[2]
  const IDENTITY = [1, 0, 0, 1, 0, 0] as const
  const traced = (mark: SceneT.Mark, direction: SceneT.Point, options?: TraceOptions): OptionT.Option<SceneT.Point> => {
    const t = mark.transform ?? IDENTITY
    switch (mutant.on) {
      // The first crossing of the ray, not the outermost: a hole's edge stops it.
      case "first-crossing":
        return real.trace(mark, direction, { ...options, hit: "first" })
      // The direction read in the mark's own space, as though the map did not turn or scale it.
      case "local-direction":
        return real.trace(mark, {
          x: t[0] * direction.x + t[2] * direction.y,
          y: t[1] * direction.x + t[3] * direction.y
        })
      // A map that flattens undone by dividing by its scale, 0.
      case "divides-by-flat":
        return t[0] * t[3] - t[1] * t[2] === 0
          ? Option.map(
            real.trace({ ...mark, transform: IDENTITY }, direction, options),
            (p) => ({ x: p.x / t[0], y: p.y / t[3] })
          )
          : real.trace(mark, direction, options)
      default:
        return real.trace(mark, direction, options)
    }
  }
  const trace: typeof real.trace = dual((args) => real.isMark(args[0]), traced)
  return {
    ...real,
    trace,
    // The R-tree packed over each mark's box in its own space, its group's map not applied.
    index: (self) =>
      mutant.on === "local-index"
        ? real.index({ ...self, groups: Array.map(self.groups ?? [], ({ transform: _transform, ...g }) => g) })
        : real.index(self)
  }
})

vi.mock(import("@effect-diagram/scene/Visual"), async (importOriginal) => {
  const real = await importOriginal()
  const { dual } = await import("effect/Function")
  const Array = await import("effect/Array")
  const Effect = await import("effect/Effect")
  const Order = await import("effect/Order")
  const String = await import("effect/String")
  const { LayoutError } = await import("@effect-diagram/scene/Solver")
  const Scene = await import("@effect-diagram/scene/Scene")
  type Prepared = Visual.PreparedVisual
  const relabel = (e: Solver.LayoutError, change: Partial<Pick<typeof e, "reason" | "owners">>) =>
    new LayoutError({
      reason: change.reason ?? e.reason,
      node: e.node,
      dimensions: e.dimensions,
      owners: change.owners ?? e.owners,
      ...(e.detail === undefined ? {} : { detail: e.detail })
    })
  const withScene = (p: Prepared, scene: Prepared["scene"]): Prepared => ({ ...p, scene })
  const byX = Order.mapInput(Order.Number, (m: Prepared["scene"]["marks"][number]) => Scene.bounds([m]).x)
  const unsuffixed = (id: string) => String.replace(id, /#\d+/g, "")
  const prepared = (
    self: Visual.Visual,
    options?: Visual.CompileOptions
  ): Effect.Effect<Prepared, Solver.LayoutError, Text.TextMetrics> => {
    const done = real.prepare(self, options)
    switch (mutant.on) {
      // A clash's error names the first owner only.
      case "one-owner":
        return Effect.mapError(
          done,
          (e) => e.reason === "Overconstrained" ? relabel(e, { owners: Array.take(e.owners, 1) }) : e
        )
      // A cycle reported as two owners of one dimension: the claims are checked before the order is sorted.
      case "cycle-as-clash":
        return Effect.mapError(done, (e) => (e.reason === "Cycle" ? relabel(e, { reason: "Overconstrained" }) : e))
      // The cache matches the root shallowly, so an edit below it reuses the stale preparation whole.
      case "stale-cache":
        return real.isPreparedVisual(options?.previous) ? Effect.succeed(options.previous) : done
      // The scene sized to its marks' extent, their offset from the origin (the padding) forgotten.
      case "unpadded-size":
        return Effect.map(done, (p) => {
          const b = Scene.bounds(p.scene.marks)
          return withScene(p, { ...p.scene, width: b.width, height: b.height })
        })
      // The marks written in a sweep's order, by where they start across, not the tree's.
      case "sweep-order":
        return Effect.map(done, (p) => withScene(p, { ...p.scene, marks: Array.sort(p.scene.marks, byX) }))
      // A repeated id is not told apart: the `#n` that makes it unique is never written.
      case "undeduped-ids":
        return Effect.map(
          done,
          (p) => withScene(p, { ...p.scene, marks: Array.map(p.scene.marks, (m) => ({ ...m, id: unsuffixed(m.id) })) })
        )
      default:
        return done
    }
  }
  const prepare: typeof real.prepare = dual((args) => real.isVisual(args[0]), prepared)
  const evaluated = (self: Prepared, options?: Visual.EvaluateOptions) => {
    const live = real.evaluate(self, options)
    if (mutant.on !== "rest-connectors") return live
    // Connectors routed at rest: Stage 2 moves the nodes and leaves the lines where Stage 1 drew them.
    const rest = new Map(Array.map(self.scene.marks, (m) => [m.id, m] as const))
    return {
      ...live,
      marks: Array.map(live.marks, (m) => (m.role === "edge" || m.role === "note" ? rest.get(m.id) ?? m : m))
    }
  }
  const evaluate: typeof real.evaluate = dual((args) => real.isPreparedVisual(args[0]), evaluated)
  // Relations applied with an off-by-one: the last declared is dropped.
  const withRelations: typeof real.withRelations = dual(
    2,
    <M extends Visual.Mode>(self: Visual.Visual<M>, relations: ReadonlyArray<Visual.Relation>) =>
      real.withRelations(self, mutant.on === "drops-last-relation" ? Array.dropRight(relations, 1) : relations)
  )
  return {
    ...real,
    prepare,
    evaluate,
    withRelations,
    // A scope that forgets to seal: its names resolve outside it.
    localize: (self) => (mutant.on === "unsealed" ? self : real.localize(self))
  }
})

type Law = Effect.Effect<Testing.LawResult, never, Text.TextMetrics>

/** `law` with `name` planted while it runs, and taken out after, however it ends. */
const planted = (name: string, law: Law): Law =>
  Effect.suspend(() => {
    mutant.on = name
    return law
  }).pipe(Effect.ensuring(Effect.sync(() => {
    mutant.on = ""
  })))

/** The law holds as the library is, and fails with `name` planted, saying `why`. */
const rejects = (name: string, law: Law, why: string) =>
  Effect.gen(function*() {
    const clean = yield* law
    expect(clean, clean.message).toEqual({ law: clean.law, ok: true })
    const result = yield* planted(name, law)
    // it.effect silences Effect's logger; whoever reruns `bun run laws` reads the counterexample here.
    // @effect-diagnostics-next-line globalConsoleInEffect:off
    console.log(`${result.law} fails on ${name}: ${result.message}`)
    expect(result.ok).toBe(false)
    expect(result.message).not.toContain("threw")
    expect(result.message).toContain(why)
  }).pipe(Effect.provide(Testing.fixedText()))

const { SceneLaws, VisualLaws } = Testing
const few = { runs: 5 }

describe("each geometry law fails on a mutant of Scene", () => {
  it.effect("traceOnBoundary: a trace that stops at the first crossing, not the outermost", () =>
    rejects("first-crossing", SceneLaws.traceOnBoundary(few), "the ray crosses the outline"))

  it.effect("traceAffine: a trace that reads its direction in the mark's own space", () =>
    rejects("local-direction", SceneLaws.traceAffine(few), "not the map's"))

  it.effect("traceTotal: a trace that undoes a flattening map by dividing by its scale", () =>
    rejects("divides-by-flat", SceneLaws.traceTotal(few), "traced at"))

  it.effect("indexAgrees: an R-tree packed over the marks' own boxes, their group's map left out", () =>
    rejects("local-index", SceneLaws.indexAgrees(few), "a brute force"))
})

describe("each Visual law fails on a mutant of Visual", () => {
  it.effect("ownership: a clash that names one owner of the two", () =>
    rejects("one-owner", VisualLaws.ownership(few), "two aligns on x failed with Overconstrained [one]"))

  it.effect("cycle: a cycle reported as a clash", () =>
    rejects("cycle-as-clash", VisualLaws.cycle(few), "the cycle failed with Overconstrained"))

  it.effect("prepareDeterminism: relations applied with an off-by-one that drops the last", () =>
    rejects("drops-last-relation", VisualLaws.prepareDeterminism(few), "in another order drew another scene"))

  it.effect("localizeSeals: a localize that forgets to seal its scope", () =>
    rejects("unsealed", VisualLaws.localizeSeals(few), "boxOf finds"))

  it.effect("cacheSound: a cache that reuses the stale preparation after an edit below the root", () =>
    rejects("stale-cache", VisualLaws.cacheSound(few), "with previous, the scene differs from a cold one"))

  it.effect("connectAttached: connectors left where Stage 1 routed them when Stage 2 moves the nodes", () =>
    rejects("rest-connectors", VisualLaws.connectAttached(few), "px off its node"))

  it.effect("bounds: a scene sized to its marks' extent, the padding forgotten", () =>
    rejects("unpadded-size", VisualLaws.bounds(few), "outside"))

  it.effect("contiguousGroups: marks written in a sweep's order, not the tree's", () =>
    rejects("sweep-order", VisualLaws.contiguousGroups(few), "marks are split"))

  it.effect("idsOnce: a repeated id never told apart", () =>
    rejects("undeduped-ids", VisualLaws.idsOnce(few), "two marks are drawn with the id"))
})
