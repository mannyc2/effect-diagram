/**
 * A figure's acts as a track of a scene, on the one engine: each cue an act of Seek's, its keys in time from the
 * moment it lands, which is its main key, and the track a fold of them, each planned from where the figure is when it
 * starts. A cue's span is the act's: it starts at its first key and lands on its main key, so an act that `lands` on a
 * word touches on it, and it ends its touch held, after which the next act may start and cut its settle short.
 * `apply` is `Seek.resolve` of the one act from that state, and `at` is `Seek.frame` of it: it solves nothing and keeps
 * nothing. Each act is solved afresh: its keys sit where the act before's sat, at `/0/keys/<k>` of a list of one, so the
 * numbers one solve settled on would start the next act's solve of another key there, and the same verb twice in two
 * places would miss its goals. The memory an act leaves is its own keys', for a drag that takes the figure over from a
 * planned key: it steps that key's spec at the key's path, so it carries on from what the key's solve chose (`drag`).
 *
 * @since 0.1.0
 */
import { Function, Schema } from "effect"
import * as Data from "../../drag/Data.ts"
import * as Drag from "../../drag/Drag.ts"
import type { Point } from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"
import * as Seek from "../seek/Seek.ts"
import * as Track from "./Track.ts"

/**
 * An act cued on a track: when it comes, its keys in time from its main key, the key at 0, how long its touch is held
 * before the next act may start, `Seek.HOLD` where it doesn't say, goals held between its keys, the numbers that
 * follow others through it, and what it brings on as it starts, as a Seek act has them.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Cue = Track.Timed & Omit<Seek.Act, "id" | "mark">

/**
 * An act cued on a track.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Cue: Schema.Codec<Cue> = Schema.Struct({
  ...Track.fields,
  keys: Schema.Array(Seek.Key),
  hold: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)).annotate({ description: "Milliseconds after its main key before the next act may start" })),
  paths: Schema.optional(Schema.Array(Seek.Path)),
  follow: Schema.optional(Schema.Array(Seek.Follow)),
  enter: Schema.optional(Schema.Array(Problem.Edit))
}).annotate({ title: "Cue", description: "An act of a figure, cued on a scene's track" })

/**
 * The figure's track at a time: the figure as it is then, what the engine remembers, and, once an act has played,
 * that act as planned with where it started.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State<S> = Readonly<{ figure: S; memory: Seek.Memory; act?: Seek.Planned<S> | undefined; before?: S | undefined }>

/**
 * The figure at a time as a state's act plays it, or as the state holds it where no act has played: where a track that
 * plays acts from its own cues finds the figure, as this one does.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const figureAt = <S>(state: State<S>, ms: number, mix: (a: S, b: S, p: number) => S): S =>
  state.act === undefined ? state.figure : Seek.frame({ start: state.before ?? state.figure, acts: [state.act] }, ms, mix)

/**
 * A figure's track: its acts planned by Seek on the drag engine, from the context's start, with its draw, its room
 * and its blend.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const make = <S>(context: Seek.Context<S>): Track.Track<State<S>, Cue> => {
  const mix = context.mix ?? Seek.lerp
  return {
    decode: Track.decoder(Cue),
    start: { figure: context.start, memory: {} },
    length: (_from, cue) => ({ lead: Math.max(0, -(cue.keys[0]?.at ?? 0)), tail: cue.hold ?? Seek.HOLD }),
    apply: (from, cue, span, input) => {
      const begins = figureAt(from, span.start, mix)
      const { id, at: _at, align: _align, ...rest } = cue
      const act: Seek.Act = { ...rest, id: id ?? input.path, mark: span.lands }
      const plan = Seek.resolve([act], { ...context, start: begins })
      // Seek's paths are into its list of one act; the act is this cue, so they are into the cue.
      const problems = plan.problems.map((problem) => ({ ...problem, path: problem.path.replace(/^\/0(?=\/|$)/, input.path) }))
      const planned = plan.acts[0]
      if (planned === undefined) return { problems }
      return { to: { figure: Seek.frame({ start: begins, acts: [planned] }, planned.end, mix), memory: plan.memory, act: planned, before: begins }, problems }
    },
    at: (step, ms) => ({ ...step.to, figure: figureAt(step.to, ms, mix) }),
    // A key that wobbles after it never quite rests; one that doesn't rests on its last key.
    rests: (step) => (step.cue.keys.some((key) => key.settle !== undefined) ? Infinity : (step.to.act?.end ?? step.span.end))
  }
}

/**
 * A planned key taken over by a reader's drag: one step of `Drag.step` on the key's spec made from where the figure is
 * at the press (`context.start`), at the key's path, so the drag reads the memory the key's solve left there and a
 * closest keeps the winner the key chose. None where the cue has no such key. Data-first or in a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const drag: {
  <S>(key: number, context: Drag.Context<S>, pointer: Point): (step: Track.Step<State<S>, Cue>) => Drag.Step<S> | undefined
  <S>(step: Track.Step<State<S>, Cue>, key: number, context: Drag.Context<S>, pointer: Point): Drag.Step<S> | undefined
} = /* @__PURE__ */ Function.dual(4, <S>(step: Track.Step<State<S>, Cue>, key: number, context: Drag.Context<S>, pointer: Point): Drag.Step<S> | undefined => {
  const spec = step.cue.keys[key]?.spec
  return spec === undefined ? undefined : Drag.step(Data.fromData(spec, context.start).spec, context, step.to.memory, pointer, { path: `/0/keys/${key}` })
})
