/**
 * The `animate` verb: a diagram set in motion, written as data, compiled, audited and, if asked, drawn as keyframes.
 * Either a story (`story`: its later entries as `Story.SpecSchema` writes them, the diagram its base) played entry by
 * entry, or a motion spec (`motion`: `Motion.SpecSchema`'s clips, which act on the diagram drawn and shown first).
 * The answer says how long it runs, where its labels fall, what `Motion.audit` finds and when, so an agent checks
 * legibility and timing without watching a video.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Story from "@effect-diagram/core/Story"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Order from "effect/Order"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { Input, RefId, type Requirements } from "./agentTypes.ts"
import { dedupeProblems, encoded, errors, isRead, putRef, read, said } from "./read.ts"
import { write } from "./verbs.ts"

const opt = Schema.optional
const field = <S extends Schema.Top>(schema: S, description: string) => opt(schema).annotate({ description })

/** Keyframes an answer draws at most. */
const MOST_FRAMES = 12

export const AnimateParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  story: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Array(Story.EntrySpec),
    "A story after the diagram, its base: entries in order, each a Layer (a fresh model), a Scenario (a JSON Patch " +
      "from the base) or a Step (a JSON Patch from the step before), with an optional transition and hold in ms"
  ),
  motion: /*#__PURE__*/ field(
    Schema.Unknown,
    "A motion spec (Motion.SpecSchema): clips that reveal, hide, emphasize, move and frame the diagram's parts by id; " +
      "the diagram is drawn and shown first"
  ),
  fps: /*#__PURE__*/ field(Schema.Finite, "Frames a second the audit looks at besides every clip's ends (10)"),
  minText: /*#__PURE__*/ field(Schema.Finite, "The least text size in px a frame may draw (11)"),
  as: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Literals(["audit", "frames"]),
    "audit (the default): what the timeline does and what is wrong with it; frames: keyframe SVGs too"
  ),
  scheme: /*#__PURE__*/ field(/*#__PURE__*/ Schema.Literals(["light", "dark"]), "light or dark, for frames")
})
export type AnimateParams = typeof AnimateParams.Type

const Finding = /*#__PURE__*/ Schema.Struct({ startMs: Schema.Finite, endMs: Schema.Finite, problem: Problem.Problem })

export const AnimateResult = /*#__PURE__*/ Schema.Struct({
  ok: Schema.Boolean,
  durationMs: Schema.Finite,
  labels: /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ name: Schema.String, atMs: Schema.Finite })),
  findings: /*#__PURE__*/ Schema.Array(Finding),
  problems: /*#__PURE__*/ Schema.Array(Problem.Problem),
  frames: /*#__PURE__*/ opt(
    /*#__PURE__*/ Schema.Array(/*#__PURE__*/ Schema.Struct({ atMs: Schema.Finite, svg: Schema.String }))
  ),
  summary: Schema.String,
  ref: /*#__PURE__*/ opt(RefId)
})
export type AnimateResult = typeof AnimateResult.Type

/** The answer to a request that could not be animated. */
export const refusedAnimate = (problems: ReadonlyArray<Problem.Problem>): AnimateResult => ({
  ok: false,
  durationMs: 0,
  labels: [],
  findings: [],
  problems,
  summary: `nothing animated: ${errors(problems)}`
})

const readMotion = /*#__PURE__*/ Schema.decodeUnknownResult(Motion.SpecSchema)

interface Compiled {
  readonly timeline: Motion.Timeline
  readonly problems: ReadonlyArray<Problem.Problem>
  /** Times worth a keyframe: each story entry once it is in, or each clip's end. */
  readonly keys: ReadonlyArray<number>
}

/** A story over the diagram's model, compiled. */
const fromStory = (d: Diagram.Any, model: unknown, entries: ReadonlyArray<Story.EntrySpec>) =>
  Effect.gen(function*() {
    const built = Story.fromSpec(d, { type: d.name, base: { id: "base", model }, entries })
    if (Result.isFailure(built)) return Problem.make("wrong-value", "/story", built.failure.message)
    const compiled = yield* Effect.exit(Story.compile(built.success))
    if (Exit.isFailure(compiled)) return said("unsupported", "the story did not draw")
    const { timeline, problems } = compiled.value
    return { timeline, problems, keys: Array.map(Motion.windows(timeline), (w) => w.end) } satisfies Compiled
  })

/**
 * A motion spec's clips over the diagram drawn and shown first, compiled; no spec, the diagram's build (its parts
 * revealed in reading order).
 */
const fromMotion = (d: Diagram.Any, model: unknown, motion: unknown) =>
  Effect.gen(function*() {
    const spec = motion === undefined ? undefined : readMotion(motion)
    if (spec !== undefined && Result.isFailure(spec)) {
      return Problem.make("wrong-value", "/motion", spec.failure.message)
    }
    const drawn = yield* Diagram.drawUnknown(d, model)
    const timeline = spec === undefined
      ? Motion.build(drawn.scene)
      : Motion.fromSpec({
        ...spec.success,
        clips: [{ clip: { _tag: "Show", scene: drawn.scene } }, ...spec.success.clips]
      })
    const keys = Array.map(Motion.windows(timeline), (w) => w.end)
    return { timeline, problems: [...drawn.problems, ...timeline.problems], keys } satisfies Compiled
  })

/** At most `most` of `keys` in order, spread evenly, the first and the last always among them. */
const spread = (keys: ReadonlyArray<number>, most: number): ReadonlyArray<number> => {
  const last = keys.length - 1
  return keys.length <= most
    ? keys
    : Array.getSomes(Array.map(Array.range(0, most - 1), (j) => Array.get(keys, Math.round((j * last) / (most - 1)))))
}

/** Keyframes at `keys` (at most twelve, spread evenly, ending on the last), each as SVG. */
const framesOf = (compiled: Compiled, scheme: "light" | "dark" | undefined) => {
  const keys = Array.sort(Array.dedupe(compiled.keys), Order.Number)
  const chosen = spread(keys, MOST_FRAMES)
  return Effect.forEach(chosen, (atMs) =>
    Effect.map(write(compiled.timeline.sample(atMs), "svg", { scheme }), (w) => ({
      atMs,
      svg: w._tag === "Svg" ? w.svg : "",
      problems: w.problems
    })), { concurrency: 1 })
}

/**
 * Compiles, audits and (with `as: "frames"`) draws an animation an agent wrote: a story after the diagram, or a
 * motion spec over it. Neither given: the diagram's build, its parts revealed in reading order.
 */
export const animate: (params: AnimateParams) => Effect.Effect<AnimateResult, never, Requirements> =
  /*#__PURE__*/ Effect.fn("effect-diagram/Agent/animate")(function*(params) {
    const r = yield* read(params.diagram)
    if (!isRead(r)) return refusedAnimate(r)
    if (params.story !== undefined && params.motion !== undefined) {
      return refusedAnimate([said("wrong-value", "give a story or a motion spec, not both")])
    }
    const ref = yield* putRef(r.diagram, r.model)
    const model = encoded(r.diagram, Diagram.salvage(r.diagram, r.model, { budget: r.budget }).model)
    const compiled = params.story !== undefined
      ? yield* fromStory(r.diagram, model, params.story)
      : yield* fromMotion(r.diagram, model, params.motion)
    if (!("timeline" in compiled)) return { ...refusedAnimate([...r.problems, compiled]), ref }
    const audit = Motion.audit(compiled.timeline, {
      ...(params.fps === undefined ? {} : { fps: params.fps }),
      ...(params.minText === undefined ? {} : { minText: params.minText })
    })
    const findings = Array.map(audit, (f) => ({ startMs: f.start, endMs: f.end, problem: f.problem }))
    const frames = params.as === "frames" ? yield* framesOf(compiled, params.scheme) : undefined
    const problems = dedupeProblems([
      ...r.problems,
      ...compiled.problems,
      ...Array.flatMap(frames ?? [], (f) => f.problems)
    ])
    const ok = findings.length === 0 && !Array.some(problems, Problem.isError)
    const durationMs = compiled.timeline.durationMs
    const labels = Array.map(Array.fromIterable(compiled.timeline.labels), ([name, atMs]) => ({ name, atMs }))
    return {
      ok,
      durationMs,
      labels,
      findings,
      problems,
      ...(frames === undefined ? {} : { frames: Array.map(frames, (f) => ({ atMs: f.atMs, svg: f.svg })) }),
      summary: `${Math.round(durationMs)} ms, ${labels.length} labels, ${findings.length} finding` +
        `${findings.length === 1 ? "" : "s"}${
          ok ? "" : `: ${errors([...problems, ...Array.map(audit, (f) => f.problem)])}`
        }`,
      ref
    }
  })
