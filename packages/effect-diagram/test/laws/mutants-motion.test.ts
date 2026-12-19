/**
 * Each Motion law fails on a bug planted in what it checks, and holds once the bug is taken out: the motion package's
 * own functions (and the scene's lint and frame times beneath them) are mocked to pass every call through, but for the
 * one mutant a test plants, so a law that passes everything cannot hide here. Each logs its counterexample's message.
 */
import type * as MotionApi from "@effect-diagram/motion/Motion"
import type * as SignalApi from "@effect-diagram/motion/Signal"
import { describe, expect, it } from "@effect/vitest"
import * as Testing from "effect-diagram/testing"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import { vi } from "vitest"
import type { Node as ClipNode } from "../../../motion/src/internal/motion/clip.ts"
import { Toy } from "../toy.ts"

/** The mutant planted, by name: none when empty, and every mocked function passes through. */
const mutant = vi.hoisted(() => ({ on: "" }))

/** Whether a clip's node places a clip at a time of its own. */
const isAt = /*#__PURE__*/ Data.taggedEnum<ClipNode>().$is("At")

/** A call passed to a function whose overloads a mock cannot spell. */
type Loose = (...args: ReadonlyArray<unknown>) => unknown

// frameExactBoundaries' mutant: an NTSC rate taken as its rounded decimal (30000/1001 as 29.97), so frame times drift
// a microsecond a frame off the one division of the rate's integers.
vi.mock(import("@effect-diagram/scene/Units"), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    frameTime: (frame, fps) => {
      if (mutant.on !== "ntsc-as-decimal") return real.frameTime(frame, fps)
      const [num, den] = typeof fps === "number" ? [fps, 1] : fps
      return (Math.round(frame) * 1000) / Number.round(num / den, 2)
    }
  }
})

// cameraText's mutant: the lint the audit runs on each frame measures text without the camera, so a camera that
// shrinks the text past reading is never said to.
vi.mock(import("@effect-diagram/scene/Scene"), async (importOriginal) => {
  const real = await importOriginal()
  const lint: Loose = (...args) => {
    const [scene, options] = args
    if (mutant.on !== "lint-ignores-camera" || !real.isScene(scene)) return (real.lint as Loose)(...args)
    const { camera: _camera, ...uncamered } = scene
    return real.lint(uncamered, options as Parameters<typeof real.lint>[1])
  }
  return { ...real, lint: lint as typeof real.lint }
})

// extrapolationModes' mutant: `wrap` reads `t % d`, which stays negative before the start, so it reads the start held.
vi.mock(import("@effect-diagram/motion/Signal"), async (importOriginal) => {
  const real = await importOriginal()
  const extrapolate: Loose = (...args) => {
    const [self, options] = args as [SignalApi.Signal<number>, { readonly left?: string }]
    if (mutant.on !== "wrap-by-remainder" || args.length !== 2 || options.left !== "wrap") {
      return (real.extrapolate as Loose)(...args)
    }
    const wrapped = (real.extrapolate as Loose)(...args) as SignalApi.Signal<number>
    return { ...wrapped, sample: (t: number) => (t < 0 ? self.sample(t % self.durationMs) : wrapped.sample(t)) }
  }
  return { ...real, extrapolate: extrapolate as typeof real.extrapolate }
})

// afterPreviousAssociative's mutant: a group starts its first clip at its own start, dropping the place the clip was
// given (`m.overlap`), so a group nested on the right loses the overlap a flat or left one keeps.
vi.mock(import("../../../motion/src/internal/motion/clip.ts"), async (importOriginal) => {
  const real = await importOriginal()
  const unplaced = (clip: MotionApi.Clip): MotionApi.Clip => {
    const node = real.nodeOf(clip)
    return isAt(node) ? real.make(node.clip) : clip
  }
  return {
    ...real,
    seq: (clips) =>
      real.seq(
        mutant.on === "group-drops-first-place" ? Array.map(clips, (c, i) => (i === 0 ? unplaced(c) : c)) : clips
      )
  }
})

vi.mock(import("@effect-diagram/motion/Motion"), async (importOriginal) => {
  const real = await importOriginal()
  const Schema = await import("effect/Schema")
  const SchemaGetter = await import("effect/SchemaGetter")
  const Transition = await import("@effect-diagram/morph/Transition")
  const Visual = await import("@effect-diagram/scene/Visual")
  // reducedCuts' mutant: `reduced` reduces a timeline and hands a transition back as it was, slides and all.
  const reduced: Loose = (...args) =>
    mutant.on === "reduced-skips-transitions" && Transition.isTransition(args[0])
      ? args[0]
      : (real.reduced as Loose)(...args)
  // specSchemaRoundTrip's mutant: the spec's Schema reads a timeline back without its narration.
  const SpecSchema = real.SpecSchema.pipe(Schema.decode({
    decode: SchemaGetter.transform((spec: MotionApi.Spec): MotionApi.Spec => {
      if (mutant.on !== "spec-drops-narration") return spec
      const { narration: _narration, ...rest } = spec
      return rest
    }),
    encode: SchemaGetter.passthrough()
  }))
  return {
    ...real,
    reduced: reduced as typeof real.reduced,
    SpecSchema: SpecSchema as unknown as typeof real.SpecSchema,
    // paintOnlySignalsPrepareOnce's mutant: `auto` never finds two frames alike but for paint, so it lays each out.
    visualSignal: (signal, render, options) => {
      let frame = 0
      const unlike = (value: Parameters<typeof render>[0]) => Visual.pad(render(value), 1e-9 * ++frame)
      return real.visualSignal(signal, mutant.on === "auto-lays-out-each-frame" ? unlike : render, options)
    },
    // playerLifecycleAndZeroLeak's mutant: a player whose pause is not wired, so its time runs on.
    player: (initial, options) =>
      mutant.on === "pause-runs-on"
        ? Effect.map(
          real.player(initial, options),
          (p): MotionApi.Player => Object.assign(Object.create(Object.getPrototypeOf(p)), p, { pause: Effect.void })
        )
        : real.player(initial, options),
    // cameraScopeAndFollow's mutant: a camera told to follow frames its targets where they start, and stays there.
    camera: (target, resetOptions) => {
      if (mutant.on !== "follow-frames-start" || target === "reset" || target.follow === undefined) {
        return real.camera(target, resetOptions)
      }
      const { follow, ...rest } = target
      return real.camera({ ...rest, focus: follow }, resetOptions)
    },
    // concurrentTargetClip's mutant: `animate` drops its `composite`, so an adding clip replaces; noSilentOverlap's:
    // it drops its `overwrite`, so a clip that says what wins is an overlap like any other.
    animate: (target, keyframes, options) => {
      const { composite, overwrite, ...rest } = options
      return real.animate(target, keyframes, {
        ...rest,
        ...(mutant.on === "animate-drops-composite" ? {} : { composite }),
        ...(mutant.on === "animate-drops-overwrite" ? {} : { overwrite })
      })
    }
  }
})

/** Runs `law` with mutant `name` planted, and takes it out after, whatever the law does. */
const planted = <A, E, R>(name: string, law: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    mutant.on = name
    return law
  }).pipe(Effect.ensuring(Effect.sync(() => {
    mutant.on = ""
  })))

/** The law holds as the library is, and fails with mutant `name` planted, saying `says`. */
const caught = <R>(law: Effect.Effect<Testing.LawResult, never, R>, name: string, says: string) =>
  Effect.gen(function*() {
    const clean = yield* law
    expect(clean, clean.message).toMatchObject({ ok: true })
    const result = yield* planted(name, law)
    // it.effect silences Effect's logger; whoever reruns `bun run laws` reads the counterexample here.
    // @effect-diagnostics-next-line globalConsoleInEffect:off
    console.log(`${result.law} fails on ${name}: ${result.message}`)
    expect(result.ok).toBe(false)
    expect(result.message).toContain(says)
  })

const { MotionLaws } = Testing

describe("each Motion law fails on a bug planted in what it checks", () => {
  it.effect("cameraText: the audit's lint measures text without the camera", () =>
    caught(MotionLaws.cameraText(Toy, { runs: 0 }), "lint-ignores-camera", "and the audit does not say so").pipe(
      Effect.provide(Testing.fixedText())
    ))

  it.effect("reducedCuts: reduced motion hands a transition back unreduced", () =>
    caught(MotionLaws.reducedCuts(Toy, { runs: 5 }), "reduced-skips-transitions", "neither where it starts").pipe(
      Effect.provide(Testing.fixedText())
    ))

  it.effect("afterPreviousAssociative: a group drops its first clip's place", () =>
    caught(MotionLaws.afterPreviousAssociative({ runs: 0 }), "group-drops-first-place", "grouped left"))

  it.effect("frameExactBoundaries: an NTSC rate taken as 29.97 drifts off its frames", () =>
    caught(
      MotionLaws.frameExactBoundaries({ runs: 0 }),
      "ntsc-as-decimal",
      "frames and one a thousandth of a ms longer"
    ))

  it.effect("extrapolationModes: wrap reads by the remainder, negative before the start", () =>
    caught(MotionLaws.extrapolationModes({ runs: 0 }), "wrap-by-remainder", "wrap reads"))

  it.effect("paintOnlySignalsPrepareOnce: auto lays a paint-only signal out each frame", () =>
    caught(MotionLaws.paintOnlySignalsPrepareOnce({ runs: 0 }), "auto-lays-out-each-frame", "measures for"))

  it.effect("playerLifecycleAndZeroLeak: a pause that does not hold the time", () =>
    caught(MotionLaws.playerLifecycleAndZeroLeak({ runs: 0 }), "pause-runs-on", "paused at"))

  it.effect("cameraScopeAndFollow: a following camera frames where its target starts", () =>
    caught(MotionLaws.cameraScopeAndFollow({ runs: 0 }), "follow-frames-start", "a followed mark ends drawn at"))

  it.effect("concurrentTargetClip: animate drops its composite, so adding replaces", () =>
    caught(MotionLaws.concurrentTargetClip({ runs: 0 }), "animate-drops-composite", "one adding clip given twice"))

  it.effect("noSilentOverlap: animate drops its overwrite, so a declared winner still overlaps", () =>
    caught(MotionLaws.noSilentOverlap({ runs: 0 }), "animate-drops-overwrite", "says what wins"))

  it.effect("specSchemaRoundTrip: the spec's Schema reads narration back as none", () =>
    caught(MotionLaws.specSchemaRoundTrip({ runs: 0 }), "spec-drops-narration", "came back as other JSON"))
})
