/**
 * The conventions', the context's and Layer 0's laws (`EffectLaws`, `ContextLaws`, `SceneLaws`) each fail on a bug
 * planted in what they check. Most of them take no subject of their own: they check the library's camera, colours,
 * guards and codecs, so the bug is planted there, each export the law reads wrapped to run as it is until a test names
 * its mutant (`mutant.on`), and taken out again after. A law that takes a subject (a diagram, a combiner) is given a
 * mutant one. Each test runs the law clean first, under the same options, so a law that fails everything cannot pass
 * here either; `bun run laws` logs each counterexample's message.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Combiner from "effect/Combiner"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { vi } from "vitest"
import { example, Toy } from "../toy.ts"

/** The mutant planted now, by name; none when empty. */
const mutant = vi.hoisted(() => ({ on: "" }))

// isScene: a guard that tells a scene by a stray key (`marks`), not its brand.
// repaint: the piped form hands its scene back unpainted.
// effectiveOpacity: a mark's own opacity, its groups' forgotten.
vi.mock(import("@effect-diagram/scene/Scene"), async (importOriginal) => {
  const real = await importOriginal()
  const { dual } = await import("effect/Function")
  const repaint = (...args: ReadonlyArray<unknown>) =>
    mutant.on === "repaint" && args.length === 1
      ? (scene: Scene.Scene) => scene
      : Reflect.apply(real.repaint, undefined, args)
  const effectiveOpacity: typeof real.effectiveOpacity = dual(
    2,
    (scene: Scene.Scene, mark: Scene.Mark): number =>
      mutant.on === "effectiveOpacity" ? mark.paint?.opacity ?? 1 : real.effectiveOpacity(scene, mark)
  )
  return {
    ...real,
    isScene: (u: unknown): u is Scene.Scene =>
      mutant.on === "isScene" ? Predicate.hasProperty(u, "marks") : real.isScene(u),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- one dual, its two forms apart
    repaint: repaint as typeof real.repaint,
    effectiveOpacity
  }
})

// millis: a number taken as milliseconds unchecked, only a written time checked for its kind.
vi.mock(import("@effect-diagram/scene/Units"), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    millis: (input, kind) =>
      mutant.on === "millis" && Predicate.isNumber(input) ? Result.succeed(input) : real.millis(input, kind)
  }
})

// withOverride: the override merged over the standard look, not over the look around it.
vi.mock(import("@effect-diagram/scene/Look"), async (importOriginal) => {
  const real = await importOriginal()
  const { dual } = await import("effect/Function")
  const withOverride: typeof real.withOverride = dual(
    2,
    <A, E, R>(self: Effect.Effect<A, E, R>, override: Look.Override): Effect.Effect<A, E, R> =>
      mutant.on === "withOverride"
        ? Effect.updateService(self, real.Current, () => real.merge(real.standard, override))
        : real.withOverride(self, override)
  )
  return { ...real, withOverride }
})

// zoomAt: zooms about the viewport's middle, wherever the pointer is.
// unproject: undoes the zoom and the move, and forgets the turn.
// interpolate: every number lerped, the zoom too, as a tween of a plain record would.
vi.mock(import("@effect-diagram/scene/Camera"), async (importOriginal) => {
  const real = await importOriginal()
  const { dual } = await import("effect/Function")
  const zoomAt: typeof real.zoomAt = dual(
    4,
    (self: Parameters<typeof real.project>[0], factor: number, anchor: Scene.Point, viewport: Scene.Size) =>
      real.zoomAt(
        self,
        factor,
        mutant.on === "zoomAt" ? { x: viewport.width / 2, y: viewport.height / 2 } : anchor,
        viewport
      )
  )
  return {
    ...real,
    zoomAt,
    unproject: (camera, viewport, screen) =>
      real.unproject(
        mutant.on === "unproject" ? real.make({ x: camera.x, y: camera.y, zoom: camera.zoom }) : camera,
        viewport,
        screen
      ),
    interpolate: (from, to, t, options) => {
      if (mutant.on !== "interpolate" || !(t > 0) || t >= 1) return real.interpolate(from, to, t, options)
      const lerp = (a: number, b: number) => a + (b - a) * t
      return real.make({
        x: lerp(from.x, to.x),
        y: lerp(from.y, to.y),
        zoom: lerp(from.zoom, to.zoom),
        rotate: lerp(from.rotate, to.rotate)
      })
    }
  }
})

// blend: a share over a half taken as that colour alone ("dominant"), or colours weighed at their weights alone, their
// alphas left out of the sums ("straight"). mapToGamut: each channel clipped, the chroma kept ("clip").
vi.mock(import("../../../scene/src/internal/scene/color.ts"), async (importOriginal) => {
  const real = await importOriginal()
  const unit = (v: number) => Number.clamp(v, { minimum: 0, maximum: 1 })
  return {
    ...real,
    blend: (colours, weights) => {
      const total = Number.sumAll(weights)
      if (!(total > 0) || colours.length !== weights.length) return real.blend(colours, weights)
      if (mutant.on === "dominant") {
        const most = Array.findFirstIndex(weights, (w) => w / total > 0.5)
        if (Option.isSome(most)) return colours[most.value]
      }
      if (mutant.on === "straight") {
        const sum = (f: (c: (typeof colours)[number]) => number) =>
          Number.sumAll(Array.zipWith(colours, weights, (c, w) => (f(c) * w) / total))
        return { lab: [sum((c) => c.lab[0]), sum((c) => c.lab[1]), sum((c) => c.lab[2])], alpha: sum((c) => c.alpha) }
      }
      return real.blend(colours, weights)
    },
    mapToGamut: (lab, gamut) => {
      if (mutant.on !== "clip") return real.mapToGamut(lab, gamut)
      const [r, g, b] = real.encodedOfLab(lab, gamut)
      return [unit(r), unit(g), unit(b)]
    }
  }
})

// Schema: a viewport written without its safe margins, which reading it back cannot restore.
vi.mock(import("@effect-diagram/scene/Viewport"), async (importOriginal) => {
  const real = await importOriginal()
  const Schema = await import("effect/Schema")
  const SchemaGetter = await import("effect/SchemaGetter")
  return {
    ...real,
    Schema: real.Schema.pipe(Schema.decode({
      decode: SchemaGetter.passthrough(),
      encode: SchemaGetter.transform((v: typeof real.Schema.Type) => {
        if (mutant.on !== "viewport") return v
        const { safe: _safe, ...rest } = v
        return rest
      })
    }))
  }
})

const { ContextLaws, EffectLaws, SceneLaws } = Testing

/** Runs `law` with the mutant `name` planted, and takes it out after, whatever the law does. */
const planted = <A, E, R>(name: string, law: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.acquireUseRelease(
    Effect.sync(() => {
      mutant.on = name
    }),
    () => law,
    () =>
      Effect.sync(() => {
        mutant.on = ""
      })
  )

/** A plain law run with the mutant `name` planted, and taken out after. */
const plantedPlain = <A>(name: string, law: () => A): A => {
  mutant.on = name
  try {
    return law()
  } finally {
    mutant.on = ""
  }
}

/** The law holds, unplanted. */
const holds = (r: Testing.LawResult) => expect(r, r.message).toEqual({ law: r.law, ok: true })

/** The law fails, for the reason it checks (`why`), not on a crash; whoever reruns `bun run laws` reads why. */
const rejects = (r: Testing.LawResult, why: string) => {
  console.log(`${r.law} fails on its mutant: ${r.message}`)
  expect(r.ok).toBe(false)
  expect(r.message).toContain(why)
  expect(r.message).not.toMatch(/threw|TypeError/)
}

/** A law that is an Effect, run clean and then with `name` planted: it holds, then fails saying `why`. */
const plantedFails = <R>(name: string, law: Effect.Effect<Testing.LawResult, never, R>, why: string) =>
  Effect.gen(function*() {
    holds(yield* law)
    const r = yield* planted(name, law)
    yield* Effect.sync(() => rejects(r, why))
  })

/** Few draws: each mutant here is caught by the law's own first cases, or by these. */
const few = { runs: 5 }

describe("EffectLaws: each law fails on a planted mutation", () => {
  it("typeIdGuardLaw: Scene.isScene telling a scene by its marks, not its brand", () => {
    holds(EffectLaws.typeIdGuardLaw())
    rejects(plantedPlain("isScene", EffectLaws.typeIdGuardLaw), "Scene.isScene takes { marks: [] }")
  })

  it.effect("pipeableAndDualParityLaw: a piped Scene.repaint that hands its scene back unpainted", () =>
    plantedFails("repaint", EffectLaws.pipeableAndDualParityLaw(Toy, example), "Scene.repaint").pipe(
      Effect.provide(Testing.fixedText())
    ))

  it("durationValidationLaw: Units.millis taking a number unchecked for its kind", () => {
    holds(EffectLaws.durationValidationLaw())
    rejects(plantedPlain("millis", EffectLaws.durationValidationLaw), "a negative clip length fails")
  })
})

describe("ContextLaws: each law fails on a planted mutation", () => {
  it.effect("lookOverrideCompositionLaw: Look.withOverride merging over the standard look, not the one around it", () =>
    plantedFails(
      "withOverride",
      ContextLaws.lookOverrideCompositionLaw(Toy, example),
      "nested overrides are the two combined"
    ).pipe(Effect.provide(Testing.fixedText())))
})

describe("SceneLaws: each law fails on a planted mutation", () => {
  it.effect("groupsCompose: Scene.effectiveOpacity forgetting the groups' opacity", () =>
    plantedFails("effectiveOpacity", SceneLaws.groupsCompose(Toy, few), "in a group of 0.5").pipe(
      Effect.provide(Testing.fixedText())
    ))

  it.effect("zoomAnchorLaw: Camera.zoomAt zooming about the viewport's middle, not the pointer", () =>
    plantedFails("zoomAt", SceneLaws.zoomAnchorLaw(few), "the anchor moved"))

  it.effect("projectUnprojectRoundTripLaw: Camera.unproject forgetting the camera's turn", () =>
    plantedFails("unproject", SceneLaws.projectUnprojectRoundTripLaw(few), "came back as"))

  it.effect("flightLaw: Camera.interpolate lerping the zoom as a plain number", () =>
    plantedFails("interpolate", SceneLaws.flightLaw(few), "from the closed form's"))

  it.effect("mixContinuous: Color.mixMany taking a colour of over half the weight as the blend", () =>
    plantedFails("dominant", SceneLaws.mixContinuous(few), "apart in OKLab for weights"))

  it.effect("mixOklabAgrees: Color.mixMany blending straight, the alphas left out of the weights", () =>
    plantedFails("straight", SceneLaws.mixOklabAgrees(few), "from the oracle's premultiplied OKLab mix"))

  it.effect("inGamut: a gamut map that clips each channel, giving up lightness, not chroma", () =>
    plantedFails("clip", SceneLaws.inGamut(few), "toGamut: "))

  it.effect("viewportSchemaRoundTrip: a Viewport codec that writes no safe margins", () =>
    plantedFails("viewport", SceneLaws.viewportSchemaRoundTrip(few), "it came back as"))

  it.effect("combinerDefsLaw: a defs combiner where the first def of a name wins", () =>
    Effect.gen(function*() {
      const firstWins = Combiner.make<Scene.Defs>((a, b) => Scene.CombinerDefs.combine(b, a))
      const options = { runs: 20 }
      holds(yield* SceneLaws.combinerDefsLaw(options))
      const r = yield* SceneLaws.combinerDefsLaw(options, firstWins)
      yield* Effect.sync(() => rejects(r, "is not the second's def"))
    }))
})
