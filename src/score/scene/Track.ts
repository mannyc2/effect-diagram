/**
 * A track: one thing on a scene's stage, such as a figure, a diagram, a camera or a page, as a fold over its own cues
 * in the order they are written. A track says where it starts, how long a cue takes from the state before it, the
 * state a cue leaves or the problems that stop it, and the state partway through a cue, the same four a type of
 * diagram gives. A cue's length comes from the state it starts from, so an act's length is known only once the act
 * before it is: what a score's fixed lengths can't say. `Scene.resolve` folds every track of a scene; a track reads
 * nothing of a clock.
 *
 * @since 0.1.0
 */
import { Result, Schema } from "effect"
import type * as Problem from "../../model/Problem.ts"
import * as Cue from "../Cue.ts"
import type * as Page from "../act/Page.ts"

/**
 * When a cue comes: its name, which another's `after` names; its anchor, a time, a word of the script, another cue's
 * end or the latest of several, as a score's cue has; and whether it starts there or lands there.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Timed = Readonly<{ id?: string | undefined; at: Cue.Anchor; align?: "starts" | "lands" | undefined }>

/**
 * The fields every cue of a scene has, for a track's own cue Schema to spread.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const fields = {
  id: Schema.optional(Schema.String.annotate({ description: "The cue's name, which another's `after` names" })),
  at: Cue.Anchor,
  align: Schema.optional(Schema.Literals(["starts", "lands"]).annotate({ description: "starts begins the cue at its anchor; lands puts the moment it lands there" }))
}

/**
 * When a cue comes.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Timed: Schema.Codec<Timed> = Schema.Struct(fields).annotate({ title: "Timed", description: "When a cue comes: its name, its anchor and its alignment" })

/**
 * How long a cue takes from a state, in milliseconds: from its start to the moment it lands, a touch for an act and
 * its end for a change (`lead`), and from then until the next cue of its track may start (`tail`), an act's touch held.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Length = Readonly<{ lead: number; tail: number }>

/**
 * How long a cue takes.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Length: Schema.Codec<Length> = Schema.Struct({
  lead: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  tail: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
}).annotate({ title: "Length", description: "Milliseconds from a cue's start to its landing, and from then to its end" })

/**
 * Where a cue is in time, in milliseconds from the scene's start: when it starts, when it lands, and when it ends, the
 * first moment the next cue of its track may start. `after` a cue is its end.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Span = Readonly<{ start: number; lands: number; end: number }>

/**
 * Where a cue is in time.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Span: Schema.Codec<Span> = Schema.Struct({ start: Schema.Finite, lands: Schema.Finite, end: Schema.Finite }).annotate({
  title: "Span",
  description: "When a cue starts, lands and ends, in milliseconds from the scene's start"
})

/**
 * One cue applied: its place among its track's cues as written, its path in the scene, the cue, its span, and the
 * states before and after it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Step<State, C> = Readonly<{ index: number; path: string; cue: C; span: Span; from: State; to: State }>

/**
 * What a track reads of the tracks resolved before it, by their names: each one's steps, and what it shows at a time.
 * Only the tracks its staff names in `reads` are there.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reader = Readonly<{
  steps: (track: string) => ReadonlyArray<Step<unknown, unknown>> | undefined
  frame: (track: string, ms: number) => unknown
}>

/**
 * What a track is given beside a state and a cue: the cue's path in the scene, the time its anchor resolved to, the
 * time of another anchor of the cue (a follow's `until`), the page's layout where the scene has one, and what it
 * reads of other tracks.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Input = Readonly<{
  path: string
  anchor: number
  time: (anchor: Cue.Anchor, path: string) => number | undefined
  layout: Page.Layout | undefined
  read: Reader
}>

/**
 * A cue applied: the state it leaves, none where a problem stops it, and its problems, each with a path in the scene
 * and a fix. A problem that doesn't stop it, such as a goal missed, comes with the state. A track that places a cue
 * itself, where its length alone can't, gives the span it took: an act that may not start before another's end and
 * touches on the first frame it then can, its length known only once it is planned there.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Applied<State> = Readonly<{ to?: State | undefined; problems: ReadonlyArray<Problem.Problem>; span?: Span | undefined }>

/**
 * A track: its cues read from the scene's data (`decode`); where it starts; the channel a cue is on, where two of its
 * cues may play at once on two channels, as a score's model and camera do; how long a cue takes from a state; the state
 * it leaves, or the problems that stop it; the state at a time from the cue's start until the track's next cue starts;
 * and when the state stops changing after a cue (`rests`), its span's end where it doesn't say, so two plans are
 * compared on what they show.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Track<State, C extends Timed = Timed> = Readonly<{
  decode(cue: unknown): Result.Result<C, string>
  start: State
  channel?(cue: C): string
  length(from: State, cue: C, input: Input): Length
  apply(from: State, cue: C, span: Span, input: Input): Applied<State>
  at(step: Step<State, C>, ms: number): State
  rests?(step: Step<State, C>): number
}>

/**
 * Any track, its state and cue unknown: what a scene's tracks are held as.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Any = Track<unknown, Timed>

/**
 * A track's `decode` from its cue's Schema: the cue, or what the Schema says is wrong with it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const decoder = <C>(schema: Schema.Decoder<C>) => {
  const decode = Schema.decodeUnknownResult(schema)
  return (cue: unknown): Result.Result<C, string> => Result.mapError(decode(cue), (error) => error.message)
}

/**
 * When a step's state stops changing: what its track says, or its span's end.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const restsOf = <State, C extends Timed>(track: Track<State, C>, step: Step<State, C>): number => (track.rests === undefined ? step.span.end : track.rests(step))
