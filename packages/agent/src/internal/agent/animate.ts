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
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as String from "effect/String"
import { Input, RefId } from "./agentTypes.ts"
import { dedupeProblems, encoded, putRef, read, said } from "./read.ts"
import { verb } from "./verb.ts"
import { write } from "./verbs.ts"

const opt = Schema.optional
const field = <S extends Schema.Top>(schema: S, description: string) => opt(schema).annotate({ description })

/** Keyframes an answer draws at most. */
const MOST_FRAMES = 12
/** Frames a second the audit looks at most: it samples `duration × fps / 1000` times, which must fit in memory. */
const MOST_FPS = 120

export const AnimateParams = /*#__PURE__*/ Schema.Struct({
  diagram: Input,
  story: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Array(Story.EntrySpec),
    "A story after the diagram, its base: entries in order, each a Layer (a fresh model), a Scenario (a JSON Patch " +
      "from the base) or a Step (a JSON Patch from the step before), with an optional transition and hold in ms"
  ),
  motion: /*#__PURE__*/ field(
    Motion.SpecSchema,
    "A motion spec (Motion.SpecSchema): clips that reveal, hide, emphasize, move and frame the diagram's parts by id; " +
      "the diagram is drawn and shown first"
  ),
  fps: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Finite.check(
      /*#__PURE__*/ Schema.isGreaterThan(0),
      /*#__PURE__*/ Schema.isLessThanOrEqualTo(MOST_FPS)
    ),
    "Frames a second the audit looks at besides every clip's ends, above 0 and at most 120 (10)"
  ),
  minText: /*#__PURE__*/ field(Schema.Finite, "The least text size in px a frame may draw (11)"),
  as: /*#__PURE__*/ field(
    /*#__PURE__*/ Schema.Literals(["audit", "frames"]),
    "audit (the default): what the timeline does and what is wrong with it; frames: keyframe SVGs too"
  ),
  scheme: /*#__PURE__*/ field(/*#__PURE__*/ Schema.Literals(["light", "dark"]), "light or dark, for frames")
})
export type AnimateParams = typeof AnimateParams.Type

const Finding = /*#__PURE__*/ Schema.Struct({
  startMs: Schema.Finite,
  endMs: Schema.Finite,
  problem: Problem.Problem,
  clipId: /*#__PURE__*/ opt(Schema.String)
})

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
const unanimated = (problems: ReadonlyArray<Problem.Problem>): AnimateResult => ({
  ok: false,
  durationMs: 0,
  labels: [],
  findings: [],
  problems,
  summary: `nothing animated: ${Problem.summary(problems)}`
})

interface Compiled {
  readonly timeline: Motion.Timeline
  readonly problems: ReadonlyArray<Problem.Problem>
  /** Times worth a keyframe: each window's end, and the middle of each that moves (`keysOf`). */
  readonly keys: ReadonlyArray<number>
}

/**
 * Times worth a keyframe: each window's end (a story entry once it is in, a clip done), and the middle of each window
 * that takes time and is no hold, so a clip that ends where it began (a pulse) shows mid-way too.
 */
const keysOf = (timeline: Motion.Timeline): ReadonlyArray<number> =>
  Array.flatMap(
    Motion.windows(timeline),
    (w) => (w.end > w.start && !String.endsWith(":hold")(w.id) ? [(w.start + w.end) / 2, w.end] : [w.end])
  )

/** A story over the diagram's model, compiled. */
const fromStory = (d: Diagram.Any, model: unknown, entries: ReadonlyArray<Story.EntrySpec>) =>
  Effect.gen(function*() {
    const story = yield* Effect.mapError(
      Effect.fromResult(Story.fromSpec(d, { type: d.name, base: { id: "base", model }, entries })),
      (e) => Problem.invalid([Problem.make("wrong-value", "/story", e.message)])
    )
    const { problems, timeline } = yield* Effect.catchCause(
      Story.compile(story),
      () => Effect.fail(Problem.invalid([said("unsupported", "the story did not draw")]))
    )
    return { timeline, problems, keys: keysOf(timeline) } satisfies Compiled
  })

/**
 * A motion spec's steps over the diagram drawn and shown first, compiled; no spec, the diagram's build (its parts
 * revealed in reading order).
 */
const fromMotion = (d: Diagram.Any, model: unknown, spec: typeof Motion.SpecSchema.Type | undefined) =>
  Effect.gen(function*() {
    const drawn = yield* Diagram.drawUnknown(d, model)
    const timeline = yield* Effect.try({
      try: () =>
        spec === undefined
          ? Motion.build(drawn.scene)
          : Motion.fromSpec({ ...spec, steps: [{ _tag: "Show", scene: drawn.scene }, ...spec.steps] }),
      catch: (cause) => {
        const why = Predicate.isError(cause) ? cause.message : globalThis.String(cause)
        return Problem.invalid([Problem.make("wrong-value", "/motion", why)])
      }
    })
    return { timeline, problems: [...drawn.problems, ...timeline.problems], keys: keysOf(timeline) } satisfies Compiled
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
      svg: "svg" in w ? w.svg : "",
      problems: w.problems
    })), { concurrency: 1 })
}

/** An animation's keyframes, for a page to play: how long it runs, its labels, and each keyframe as SVG. */
export interface Preview {
  readonly durationMs: number
  readonly labels: ReadonlyArray<{ readonly name: string; readonly atMs: number }>
  readonly frames: ReadonlyArray<{ readonly atMs: number; readonly svg: string }>
}

/** An answer, and the animation's keyframes when they were asked for a preview and it compiled. */
export interface Previewed {
  readonly answer: AnimateResult
  readonly preview: Preview | undefined
}

/** One compile of a request: its answer, and with `preview`, its keyframes whatever `as` asked for. */
const animated = /*#__PURE__*/ Effect.fnUntraced(function*(params: AnimateParams, preview: boolean) {
  const r = yield* read(params.diagram)
  if (params.story !== undefined && params.motion !== undefined) {
    return yield* Problem.invalid([said("wrong-value", "give a story or a motion spec, not both")])
  }
  const ref = yield* putRef(r.diagram, r.model)
  const kept = Diagram.salvage(r.diagram, r.model, { budget: r.budget })
  const model = encoded(r.diagram, kept.model)
  // What is animated is what could be kept of the diagram, so what was left out is said here: no drawing finds it.
  const found = [...r.problems, ...kept.problems]
  const made = yield* Effect.result(
    params.story !== undefined
      ? fromStory(r.diagram, model, params.story)
      : fromMotion(r.diagram, model, params.motion)
  )
  if (Result.isFailure(made)) {
    const answer: AnimateResult = { ...unanimated([...found, ...made.failure.problems]), ref }
    return { answer, preview: undefined } satisfies Previewed
  }
  const compiled = made.success
  const audit = Motion.audit(compiled.timeline, {
    ...(params.fps === undefined ? {} : { fps: Math.min(params.fps, MOST_FPS) }),
    ...(params.minText === undefined ? {} : { minText: params.minText })
  })
  const findings = Array.map(audit, (f) => ({
    startMs: f.start,
    endMs: f.end,
    problem: f.problem,
    ...(f.clipId === undefined ? {} : { clipId: f.clipId })
  }))
  const drawn = params.as === "frames" || preview ? yield* framesOf(compiled, params.scheme) : undefined
  const frames = params.as === "frames" ? drawn : undefined
  const problems = dedupeProblems([
    ...found,
    ...compiled.problems,
    ...Array.flatMap(frames ?? [], (f) => f.problems)
  ])
  const ok = findings.length === 0 && !Array.some(problems, Problem.isError)
  const durationMs = compiled.timeline.durationMs
  const labels = Array.map(Array.fromIterable(compiled.timeline.labels), ([name, atMs]) => ({ name, atMs }))
  const svgs = Array.map(drawn ?? [], (f) => ({ atMs: f.atMs, svg: f.svg }))
  const answer: AnimateResult = {
    ok,
    durationMs,
    labels,
    findings,
    problems,
    ...(frames === undefined ? {} : { frames: svgs }),
    summary: `${Math.round(durationMs)} ms, ${labels.length} labels, ${findings.length} finding` +
      `${findings.length === 1 ? "" : "s"}${
        ok ? "" : `: ${Problem.summary([...problems, ...Array.map(audit, (f) => f.problem)])}`
      }`,
    ref
  }
  return { answer, preview: drawn === undefined ? undefined : { durationMs, labels, frames: svgs } } satisfies Previewed
})

/**
 * Compiles, audits and (with `as: "frames"`) draws an animation an agent wrote: a story after the diagram, or a
 * motion spec over it. Neither given: the diagram's build, its parts revealed in reading order.
 */
export const animate = /*#__PURE__*/ verb({
  verb: "animate",
  description: "Sets a diagram in motion, a story of its states or a motion spec: how long it runs, its labels, " +
    "what the audit finds and when, and keyframes if asked.",
  params: AnimateParams,
  result: AnimateResult,
  refused: unanimated,
  run: /*#__PURE__*/ Effect.fnUntraced(function*(params) {
    return (yield* animated(params, false)).answer
  })
})

/**
 * `animate`, compiled once for its answer and for a page's preview: the keyframes are drawn whatever `as` asked for,
 * and the answer is what `animate` gives. A refused request has no preview.
 */
export const previewed = /*#__PURE__*/ Effect.fn("effect-diagram/Agent/animate")(
  function*(params: AnimateParams) {
    return yield* animated(params, true)
  },
  /*#__PURE__*/ Effect.catch(({ problems }) =>
    Effect.succeed<Previewed>({ answer: unanimated(problems), preview: undefined })
  )
)
