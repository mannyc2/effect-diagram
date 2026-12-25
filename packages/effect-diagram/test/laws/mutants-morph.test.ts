/**
 * Each morph law (`MorphLaws`) fails on a mutant planted in the part of `@effect-diagram/morph` it speaks for, and
 * holds on the module as it is. A mutant is a bug such a module could ship: a blend that averages a map's entries, a
 * mark that fades by the states that hold it alone, a polygon morph that pairs corners by index, a contrast guard left
 * off between the ends, a blend that loses its text's colour, an opacity that is no number, a spring stepped by Euler,
 * a retarget that drops the velocity, a sprung curve that forgets the motion's length. Each is planted by a wrapper
 * that gives the module's own export unless the switch names it.
 */
import { describe, expect, it } from "@effect/vitest"
import type * as Morph from "effect-diagram/Morph"
import * as Scene from "effect-diagram/Scene"
import type * as Spring from "effect-diagram/Spring"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { vi } from "vitest"
import { isPath, isText } from "../tags.ts"

/** The mutant planted, by name: none when empty. */
const mutant = vi.hoisted(() => ({ on: "" }))

type Mutant = "matrix" | "holders" | "index" | "endsOnly" | "unread" | "nan" | "euler" | "still" | "seconds"

// ---------------------------------------------------------------------------------------------------------------
// The mutants, each as the module would compute it
// ---------------------------------------------------------------------------------------------------------------

const sceneOf = (s: Morph.State): Scene.Scene => (Scene.isScene(s) ? s : s.scene)

/**
 * `holders`: a mark's opacity is the average of the states that hold it, by their weights, rather than every state's
 * weight: a mark one state holds at a sliver of weight is drawn at that state's full opacity, so it pops in.
 */
const byHolders = (
  blended: Scene.Scene,
  states: ReadonlyArray<Morph.State>,
  weights: ReadonlyArray<number>
): Scene.Scene => {
  const sum = Number.sumAll(weights)
  const share = (id: string) =>
    Number.sumAll(
      Array.map(states, (s, k) =>
        Array.some(sceneOf(s).marks, (m) => m.id === id) && sum > 0
          ? (weights[k] ?? 0) / sum
          : 0)
    )
  return {
    ...blended,
    marks: Array.map(blended.marks, (m) => {
      const held = share(m.id)
      const opacity = m.paint?.opacity
      return opacity === undefined || held <= 0 ? m : { ...m, paint: { ...m.paint, opacity: opacity / held } }
    })
  }
}

/** A contour's numbers made `length` long by repeating its end as degenerate segments. */
const padded = (points: ReadonlyArray<number>, length: number): ReadonlyArray<number> => {
  const ex = points[points.length - 2] ?? 0
  const ey = points[points.length - 1] ?? 0
  return [...points, ...Array.makeBy(Math.max(0, length - points.length), (i) => (i % 2 === 0 ? ex : ey))]
}

/** The outline of the path `id` in a scene, if it has one. */
const outlineOf = (scene: Scene.Scene, id: string): Option.Option<Scene.Outline> =>
  Option.flatMap(
    Array.findFirst(scene.marks, (m) => m.id === id),
    (m) => (isPath(m) ? Option.some(m.outline) : Option.none())
  )

/**
 * `index`: two paths morph by pairing their numbers in the order each is written, the shorter padded at its end, with
 * no turn or reversal to line their corners up: a triangle into a star written the other way round crosses itself.
 */
const byIndex = (blended: Scene.Scene, from: Scene.Scene, to: Scene.Scene, t: number): Scene.Scene => ({
  ...blended,
  marks: Array.map(blended.marks, (m) => {
    if (!isPath(m)) return m
    const pair = Option.all([outlineOf(from, m.id), outlineOf(to, m.id)])
    if (Option.isNone(pair)) return m
    const [a, b] = pair.value
    const contours = Array.zipWith(a.contours, b.contours, (p, q) => {
      const length = Math.max(p.points.length, q.points.length)
      const ps = padded(p.points, length)
      const qs = padded(q.points, length)
      return { closed: p.closed, points: Array.makeBy(length, (i) => (1 - t) * (ps[i] ?? 0) + t * (qs[i] ?? 0)) }
    })
    return { ...m, outline: { ...a, contours } }
  })
})

/**
 * `euler`: the channel stepped by semi-implicit Euler in substeps of a 60th of a second, the last one short, in place
 * of the closed form: two steps cut the time at another place than one step of their sum.
 */
const euler = (self: Spring.Channel, dtMs: number): Spring.Channel => {
  const w = 2 * Math.PI * self.config.frequency
  const z = self.config.damping
  let value = self.value
  let velocity = self.velocity
  for (let left = Math.max(0, dtMs) / 1000; left > 1e-12; left -= 1 / 60) {
    const h = Math.min(left, 1 / 60)
    const x = value
    velocity = Array.map(velocity, (v, i) => v + h * (-w * w * ((x[i] ?? 0) - (self.target[i] ?? 0)) - 2 * z * w * v))
    value = Array.map(x, (xi, i) => xi + h * (velocity[i] ?? 0))
  }
  return { ...self, value, velocity }
}

/** `unread`: a scene's texts with no colour of their own, as a blend that lost it would draw them. */
const colourless = (scene: Scene.Scene): Scene.Scene => ({
  ...scene,
  marks: Array.map(scene.marks, (m) => (isText(m) ? { ...m, paint: { opacity: m.paint?.opacity } } : m))
})

/** `nan`: a scene whose marks' opacity is no number, as a blend that divides nothing by nothing would draw it. */
const immeasurable = (scene: Scene.Scene): Scene.Scene => ({
  ...scene,
  marks: Array.map(scene.marks, (m) => ({ ...m, paint: { ...m.paint, opacity: NaN } }))
})

vi.mock(import("@effect-diagram/morph/Morph"), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    // `matrix`: a blend averages each entry of its maps, as `transform: "matrix"` does, so a half turn collapses.
    blend: (states, weights, options) =>
      mutant.on === "matrix"
        ? real.blend(states, weights, { ...options, transform: "matrix" })
        : mutant.on === "holders"
        ? byHolders(real.blend(states, weights, options), states, weights)
        : mutant.on === "nan"
        ? immeasurable(real.blend(states, weights, options))
        : real.blend(states, weights, options),
    blendTransforms: (transforms, weights, options) =>
      real.blendTransforms(transforms, weights, mutant.on === "matrix" ? { ...options, transform: "matrix" } : options),
    between: (from, to, progress, options) => {
      if (mutant.on === "index") {
        return byIndex(real.between(from, to, progress, options), sceneOf(from), sceneOf(to), progress)
      }
      // `endsOnly`: the contrast guard is asked of the two ends alone, each legible, and left off between them.
      if (mutant.on === "endsOnly" && progress > 0 && progress < 1) {
        const { contrast: _contrast, ...rest } = options ?? {}
        return real.between(from, to, progress, rest)
      }
      if (mutant.on === "unread" && progress > 0 && progress < 1) {
        return colourless(real.between(from, to, progress, options))
      }
      if (mutant.on === "nan" && progress > 0 && progress < 1) {
        return immeasurable(real.between(from, to, progress, options))
      }
      return real.between(from, to, progress, options)
    }
  }
})

vi.mock(import("@effect-diagram/morph/Spring"), async (importOriginal) => {
  const real = await importOriginal()
  // The factory runs before this file's imports are bound: what it calls now, it imports itself.
  const { dual } = await import("effect/Function")
  const step: typeof real.step = dual(
    2,
    (self: Spring.Channel, dtMs: number): Spring.Channel =>
      mutant.on === "euler" ? euler(self, dtMs) : real.step(self, dtMs)
  )
  // `still`: a new target starts the channel from rest, its velocity dropped.
  const retarget: typeof real.retarget = dual(
    2,
    (self: Spring.Channel, target: ReadonlyArray<number>): Spring.Channel =>
      mutant.on === "still"
        ? { ...real.retarget(self, target), velocity: Array.map(self.velocity, () => 0) }
        : real.retarget(self, target)
  )
  return { ...real, step, retarget }
})

vi.mock(import("@effect-diagram/morph/Curve"), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    // `seconds`: a sprung curve runs over a second whatever the motion's length, so its start slope is v0, not T · v0.
    spring: (config) => {
      const curve = real.spring(config)
      return mutant.on === "seconds"
        ? { ...curve, sample: (x, _durationMs, extrapolate) => curve.sample(x, 1000, extrapolate) }
        : curve
    }
  }
})

// ---------------------------------------------------------------------------------------------------------------
// The laws, each clean and then on its mutant
// ---------------------------------------------------------------------------------------------------------------

/** `law` run with `name` planted, the switch cleared after whatever the law does. */
const planted = <A, E, R>(name: Mutant, law: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    mutant.on = name
    return law
  }).pipe(Effect.ensuring(Effect.sync(() => {
    mutant.on = ""
  })))

/** The law holds on the module as it is, and fails on `name` for a reason that says `said`. */
const rejects = (
  law: (options?: Testing.SceneLaws.CheckOptions) => Effect.Effect<void, Testing.LawError>,
  name: Mutant,
  said: string
) =>
  Effect.gen(function*() {
    const options = { runs: 5 }
    yield* law(options)
    const result = yield* Effect.flip(planted(name, law(options)))
    // it.effect silences Effect's logger; whoever reruns `bun run laws` reads the counterexample here.
    // @effect-diagnostics-next-line globalConsoleInEffect:off
    console.log(`${result.law} fails on its mutant (${name}): ${result.message}`)
    expect(result.message).toContain(said)
  })

const { MorphLaws } = Testing

describe("each morph law fails on a planted mutant of the morph module", () => {
  it.effect("noCollapseLaw: a blend that averages its maps' entries collapses a half turn", () =>
    rejects(MorphLaws.noCollapseLaw, "matrix", "the area went from"))

  it.effect("unionContinuityLaw: a mark faded by the states that hold it alone pops in", () =>
    rejects(MorphLaws.unionContinuityLaw, "holders", "went from opacity"))

  it.effect("noBowTieLaw: a path morph that pairs corners by index crosses itself", () =>
    rejects(MorphLaws.noBowTieLaw, "index", "the morph crosses itself"))

  it.effect("contrastNeverBelowLaw: a contrast guard asked only of the ends lets the text fade under its floor", () =>
    rejects(MorphLaws.contrastNeverBelowLaw, "endsOnly", "of the way the blend's text stands at"))

  it.effect("contrastNeverBelowLaw: a frame whose text has no colour to read is no pass", () =>
    rejects(
      MorphLaws.contrastNeverBelowLaw,
      "unread",
      "of the way the blend shows no text on a card in colours to read"
    ))

  it.effect("unionContinuityLaw and contrastNeverBelowLaw: an opacity that is no number is no pass", () =>
    Effect.gen(function*() {
      yield* rejects(MorphLaws.unionContinuityLaw, "nan", "went from opacity NaN")
      yield* rejects(
        MorphLaws.contrastNeverBelowLaw,
        "nan",
        "of the way the blend shows no text on a card in colours to read"
      )
    }))

  it.effect("stepSemigroupLaw: a spring stepped by Euler substeps is not one step of the sum", () =>
    rejects(MorphLaws.stepSemigroupLaw, "euler", "stepped twice it is"))

  it.effect("retargetC1Law: a retarget that starts from rest breaks the velocity", () =>
    rejects(MorphLaws.retargetC1Law, "still", "before the retarget and"))

  it.effect("curveStartVelocityLaw: a sprung curve that runs over a second whatever its length", () =>
    rejects(MorphLaws.curveStartVelocityLaw, "seconds", "it starts at a slope of"))
})
