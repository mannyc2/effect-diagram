/**
 * The vocabulary `Script`, `Move` and `Manner` share with their implementation: the facts every actor understands, an
 * actor and its seams, a move's keys, and a line with what it reports. None of the facts names a body: how a body
 * presses, lands or reaches is its manner's. The public modules re-export these.
 */
import * as Patch from "@effect-diagram/doc/Patch"
import type * as Problem from "@effect-diagram/doc/Problem"
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Array from "effect/Array"
import * as Context from "effect/Context"
import * as Data from "effect/Data"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as HashMap from "effect/HashMap"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import * as Rational from "effect/Rational"
import * as Schema from "effect/Schema"
import type { Cue } from "./cue.ts"
import type { Join, Length } from "./mix.ts"

export type { Length } from "./mix.ts"
import { type Page, Part, Point } from "./pageTypes.ts"

const id = /*#__PURE__*/ Schema.optionalKey(
  /*#__PURE__*/ Schema.String.annotate({
    description: "Repeated by the fact's moments and contacts: a tool call's id."
  })
)
const way = /*#__PURE__*/ Schema.optionalKey(
  /*#__PURE__*/ Schema.String.annotate({
    description: "A way of moving the actor's manner offers, by name: pound, flip, hop."
  })
)

/** The actor is on a part of the page, beside or over another. A state. */
export const Arrived = /*#__PURE__*/ Schema.TaggedStruct("Arrived", {
  on: Part,
  near: /*#__PURE__*/ Schema.optionalKey(Part),
  over: /*#__PURE__*/ Schema.optionalKey(Part),
  by: way,
  id
}).annotate({
  description: "The actor is on a part of the page, beside or over another. A state."
})

/** One of the actor's layers holds a named pose, aimed at a part if one is given (`camera` is the viewer). A state. */
export const Posed = /*#__PURE__*/ Schema.TaggedStruct("Posed", {
  name: /*#__PURE__*/ Schema.String.annotate({ description: "One of the actor's own pose names." }),
  toward: /*#__PURE__*/ Schema.optionalKey(Part),
  id
}).annotate({
  description:
    "One of the actor's layers holds a named pose, aimed at a part if one is given (camera is the viewer). A state."
})

/** The actor's model has this change: a trim to a number, a node added to a flowchart. A state. */
export const Patched = /*#__PURE__*/ Schema.TaggedStruct("Patched", { patch: Patch.Patch, id }).annotate({
  description:
    "The actor's model has this change, as JSON Patch: a trim to a number, a node added to a flowchart. A state."
})

/** The actor is drawn in this look. A state. */
export const Restyled = /*#__PURE__*/ Schema.TaggedStruct("Restyled", { look: Schema.String, id }).annotate({
  description: "The actor is drawn in this look. A state."
})

/** The actor is over a part. A contact. */
export const Hovered = /*#__PURE__*/ Schema.TaggedStruct("Hovered", { part: Part, id }).annotate({
  description: "The actor is over a part. A contact."
})

/** The actor has pressed a part, `clicks` times at once (1 unless given). A contact. */
export const Pressed = /*#__PURE__*/ Schema.TaggedStruct("Pressed", {
  part: Part,
  clicks: /*#__PURE__*/ Schema.optionalKey(
    /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isBetween({ minimum: 1, maximum: 3 }))
  ),
  by: way,
  id
}).annotate({
  description: "The actor has pressed a part, clicks times at once (1 unless given). A contact."
})

/** The actor holds a part. A contact: a grip. */
export const Held = /*#__PURE__*/ Schema.TaggedStruct("Held", { part: Part, id }).annotate({
  description: "The actor holds a part. A contact: a grip."
})

/** What the actor held is in this state: in a part, or at a value. A contact: a release. */
export const Dropped = /*#__PURE__*/ Schema.TaggedStruct("Dropped", {
  part: Part,
  into: /*#__PURE__*/ Schema.optionalKey(Part),
  at: /*#__PURE__*/ Schema.optionalKey(Schema.Finite),
  id
}).annotate({
  description: "What the actor held is in this state: in a part, or at a value. A contact: a release."
})

/** The text is in a part. A contact. */
export const Typed = /*#__PURE__*/ Schema.TaggedStruct("Typed", { part: Part, text: Schema.String, id }).annotate({
  description: "The text is in a part. A contact."
})

/** The page shows this part. A contact. */
export const Scrolled = /*#__PURE__*/ Schema.TaggedStruct("Scrolled", { to: Part, id }).annotate({
  description: "The page shows this part. A contact."
})

/** The facts every actor understands, one tagged union. An actor may add its own beside them. */
export const Fact = /*#__PURE__*/ Schema.Union([
  Arrived,
  Posed,
  Patched,
  Restyled,
  Hovered,
  Pressed,
  Held,
  Dropped,
  Typed,
  Scrolled
]).pipe(/*#__PURE__*/ Schema.toTaggedUnion("_tag"))
export type Fact = typeof Fact.Type

/** The facts that are inputs to a page: each is a contact, on the frame of the moment its actor's manner names. */
export const ContactFact = /*#__PURE__*/ Schema.Union([Hovered, Pressed, Held, Dropped, Typed, Scrolled]).pipe(
  /*#__PURE__*/ Schema.toTaggedUnion("_tag")
)
export type ContactFact = typeof ContactFact.Type

/**
 * The shared facts, told apart by tag: a guard reads the tag alone, where the Schema's own (`Fact.guards`) checks the
 * whole fact. Take one once, where it is used (`isFact("Held")`); it narrows a contact's fact as well.
 */
export const { $is: isFact } = /*#__PURE__*/ Data.taggedEnum<Fact>()

/** A fact on a time (ms in JSON), on a narrated word, or (with neither) after the fact before it. */
export interface Entry<F> {
  readonly at?: Duration.Duration | undefined
  readonly word?: Cue | undefined
  readonly fact: F
}

/** A script: facts on times. Data, not a program: an agent writes it as JSON, and a recast runs nothing. */
export interface Script<F = Fact> extends Pipeable.Pipeable {
  readonly entries: ReadonlyArray<Entry<F>>
}

/** The film's frame rate, exact: 30000/1001 is a `Rational`. A film provides it once; it is 60 unless provided. */
export class FrameRate extends /*#__PURE__*/ Context.Reference<Rational.Rational>("effect-diagram/Script/FrameRate", {
  defaultValue: () => Rational.makeUnsafe(60n, 1n)
}) {}

/** A frame's number, never taken for a time. */
export const Frame = /*#__PURE__*/ Schema.Int.check(/*#__PURE__*/ Schema.isGreaterThanOrEqualTo(0)).pipe(
  /*#__PURE__*/ Schema.brand("Frame")
)
export type Frame = typeof Frame.Type

/** A named moment of a line: a landing, a contact, a takeoff, with where its point was and how fast it came. */
export const Moment = /*#__PURE__*/ Schema.Struct({
  /** The key's name, or `start` for the start of a move. */
  name: Schema.String,
  /** The index of the fact whose move it is in. */
  fact: Schema.Int,
  id,
  time: Schema.DurationFromMillis,
  frame: Frame,
  /** Whether its fact's time pinned it. */
  pinned: Schema.Boolean,
  /** The actor's point the key names, on the page. */
  point: /*#__PURE__*/ Schema.optionalKey(Point),
  /** How fast that point arrived, in px a second. */
  speed: Schema.Finite
}).annotate({ identifier: "Moment" })
export type Moment = typeof Moment.Type

/** A contact: an input on its frame, the actor's point that makes it, and how hard (the point's speed, px a second). */
export const Contact = /*#__PURE__*/ Schema.Struct({
  fact: ContactFact,
  index: Schema.Int,
  time: Schema.DurationFromMillis,
  frame: Frame,
  point: /*#__PURE__*/ Schema.optionalKey(Point),
  /** The actor's named point that makes it, when its key names one: a corner, the base, a hand. */
  with: /*#__PURE__*/ Schema.optionalKey(Schema.String),
  force: Schema.Finite
}).annotate({ identifier: "Contact" })
export type Contact = typeof Contact.Type

/**
 * A fact's move on the body's track: when the actor leaves and when it lands, and the part its fact names (the part
 * it arrives over, beside or on, presses, drops into or scrolls to). What a camera frames as the action, and a contact
 * sheet's spans.
 */
export const Span = /*#__PURE__*/ Schema.Struct({
  fact: Schema.Int,
  id,
  start: Schema.DurationFromMillis,
  end: Schema.DurationFromMillis,
  part: /*#__PURE__*/ Schema.optionalKey(Part)
}).annotate({ identifier: "Span" })
export type Span = typeof Span.Type

/** A part the page doesn't have. */
export class UnknownPart extends /*#__PURE__*/ Schema.TaggedError<
  UnknownPart,
  { readonly "~effect-diagram/motion/UnknownPart": unique symbol }
>()("UnknownPart", {
  part: Schema.String
}) {
  override get message(): string {
    return `the page has no part "${this.part}"`
  }
}

/** A pose the actor doesn't have. */
export class UnknownPose extends /*#__PURE__*/ Schema.TaggedError<
  UnknownPose,
  { readonly "~effect-diagram/motion/UnknownPose": unique symbol }
>()("UnknownPose", {
  pose: Schema.String
}) {
  override get message(): string {
    return `the actor has no pose "${this.pose}"`
  }
}

/** A way of moving (`by`) the actor's manner doesn't offer. */
export class UnknownWay extends /*#__PURE__*/ Schema.TaggedError<
  UnknownWay,
  { readonly "~effect-diagram/motion/UnknownWay": unique symbol }
>()("UnknownWay", {
  way: Schema.String
}) {
  override get message(): string {
    return `the actor's manner has no way "${this.way}"`
  }
}

/** A fact the actor doesn't understand. */
export class UnknownFact extends /*#__PURE__*/ Schema.TaggedError<
  UnknownFact,
  { readonly "~effect-diagram/motion/UnknownFact": unique symbol }
>()("UnknownFact", {
  fact: Schema.String
}) {
  override get message(): string {
    return `the actor doesn't understand "${this.fact}"`
  }
}

/** A state the actor can't reach: a key fails its check, or a reach can't be solved. */
// @effect-diagnostics-next-line schemaClassMissingBrand:off -- drag's own `Unreachable` (`Drag.solve`, `Drag.targetOf`) must stay assignable to this one, so a script's seam that solves a drag fails as it did
export class Unreachable extends /*#__PURE__*/ Schema.TaggedError<Unreachable>()("Unreachable", {
  reason: Schema.String
}) {
  override get message(): string {
    return this.reason
  }
}

/** A state the fact would make that the actor's Schema rejects: a patch that doesn't hold. */
export class InvalidState extends /*#__PURE__*/ Schema.TaggedError<
  InvalidState,
  { readonly "~effect-diagram/motion/InvalidState": unique symbol }
>()("InvalidState", {
  reason: Schema.String
}) {
  override get message(): string {
    return this.reason
  }
}

/** What a seam an author writes fails with: the planner reports each as a Problem at its fact and goes on. */
export type ScriptError = UnknownPart | UnknownPose | UnknownWay | UnknownFact | Unreachable | InvalidState

/** A key state of a move: a state like any other, checked and drawable as a still. */
export interface Key<S, R = never> {
  readonly state: S
  /** A moment: what a fact pins, and what an accent or a sound hangs on. */
  readonly name: Option.Option<string>
  /** The join into this key. */
  readonly length: Length
  /** How the key before becomes this one; the line's own blend if none. */
  readonly join: Option.Option<Join<S, R>>
  /** The actor's named point that matters here: what touches at a contact, what lands at a landing. */
  readonly point: Option.Option<string>
  /** Frames the line's time stops for once the key is reached: a hit-stop, counted in the move's length. */
  readonly freeze: number
}

/** A part of a state that moves on its own track: a face's pose, a look. Moves on one track replace each other. */
export interface Focus<S> {
  /** What the track is called in Problems. */
  readonly name: string
  /** `into` with the focused part taken from `from`. */
  readonly take: (from: S, into: S) => S
}

/** A move of one part of the state, alongside the body's: on its own track, from its fact's time. */
export interface Layer<S, R = never> {
  readonly focus: Focus<S>
  readonly keys: Array.NonEmptyReadonlyArray<Key<S, R>>
}

/** How an actor goes from one state to the next: the key states between, the last the state it goes to. */
export interface Move<S, R = never> extends Pipeable.Pipeable {
  readonly from: S
  /** The last is the state it goes to. A body that doesn't move has one key, at no length. */
  readonly keys: Array.NonEmptyReadonlyArray<Key<S, R>>
  /** Parts of the state that move alongside, each on its own track. */
  readonly layers: ReadonlyArray<Layer<S, R>>
}

/** What a manner is told besides the two states: the room the scene leaves before the pin, and a way asked for. */
export interface Room {
  /** From where the actor stands free to the time its fact pins; infinite when nothing pins it. */
  readonly length: Duration.Duration
  readonly by: Option.Option<string>
}

/** How an actor goes from any of its states to any other: an Effect, which may read the page or fail. */
export interface Manner<S, R = never> {
  (from: S, to: S, room: Room): Effect.Effect<Move<S, R>, ScriptError, Page | R>
}

/**
 * What an actor stands on that moves under it: where it is at a time of the line, in the page's space. A scroll's
 * page is one, moved up by the scroll. `Script.riding` gives an actor its ground.
 */
export interface Ground<R = never> {
  readonly at: (time: Duration.Duration) => Effect.Effect<Point, never, R>
}

/** Anything with states a script moves. Every seam is an Effect. */
export interface Actor<S, F = Fact, R = never> {
  /** Its name, for Problems, seeds and the cast. */
  readonly name: string
  readonly state: Schema.Codec<S, unknown>
  readonly facts: Schema.Codec<F, unknown>
  /** What a fact makes true. */
  readonly update: (state: S, fact: F) => Effect.Effect<S, ScriptError, Page>
  readonly manner: Manner<S, R>
  readonly draw: (state: S) => Effect.Effect<Scene.Scene, never, R>
  /** What moves while a state holds: a function of the state and the time into the hold alone. */
  readonly idle?: ((state: S, time: Duration.Duration) => Effect.Effect<S, never, R>) | undefined
  /**
   * How it rides a ground that moves under it while a state holds: the state at a time of the line, its idle
   * included, given what the ground does. It may read the ground at any time, before or after. Absent: it stands
   * still on whatever carries it.
   */
  readonly ride?:
    | (<R2>(state: S, ground: Ground<R2>, time: Duration.Duration) => Effect.Effect<S, never, R | R2>)
    | undefined
  /** What it stands on that moves, from `Script.riding`; absent when nothing moves under it. */
  readonly ground?: Ground<R> | undefined
  /** Which moment of its move a fact's time names (`contact`, `start`); the move's end when none. */
  readonly align?: ((fact: F) => Option.Option<string>) | undefined
  /** Its named points in the page's space: what a contact touches with, where a prop is held. */
  readonly points?: ((state: S) => Effect.Effect<HashMap.HashMap<string, Point>, never, R>) | undefined
  /** How long a state holds at least before a fact with no time follows it; none unless given. */
  readonly hold?: Duration.Duration | undefined
  /** How it is drawn when its drawings blend rather than its states mix: a diagram's. Absent: each state is drawn. */
  readonly drawn?: Drawn<S, R> | undefined
}

/**
 * How an actor is drawn when its drawings blend rather than its states mix, as a plain diagram's do (the thesis's
 * blend): each key drawn after the one before it, so a layout keeps what it can, and a change between two drawings
 * blended mark by mark.
 */
export interface Drawn<S, R = never> {
  /** A key's drawing, after the drawing of the key before it (none for the first). */
  readonly after: (state: S, previous: Option.Option<Scene.Scene>) => Effect.Effect<Scene.Scene, never, R>
  /** The drawing `elapsed` into a change of `length` from one drawing to the next. */
  readonly between: (
    from: Scene.Scene,
    to: Scene.Scene,
    length: Duration.Duration
  ) => (elapsed: Duration.Duration) => Scene.Scene
}

/** A key placed on a line: its time and frame, and the fact whose move it is in. */
export interface Placed<S> {
  readonly time: Duration.Duration
  readonly state: S
  readonly name: Option.Option<string>
  readonly fact: number
}

/**
 * A planned line of states: any time from the facts alone, its moments and contacts on their frames, its Problems.
 * @stability unstable
 */
export interface Line<S, R = never> extends Pipeable.Pipeable {
  readonly name: string
  readonly rate: Rational.Rational
  /** Where the last move ends. */
  readonly duration: Duration.Duration
  /** The state at any time, by replay of the plan: the same however it is sought. */
  readonly at: (time: Duration.Input) => Effect.Effect<S, never, R>
  /** The actor's drawing of a state. */
  readonly draw: (state: S) => Effect.Effect<Scene.Scene, never, R>
  /** What is drawn at any time: the state there drawn, or a drawn actor's keys and the blend between them. */
  readonly scene: (time: Duration.Input) => Effect.Effect<Scene.Scene, never, R>
  /** The actor's named point at a time, in the page's space; none when it names no such point. */
  readonly point: (time: Duration.Input, name: string) => Effect.Effect<Option.Option<Point>, never, R>
  readonly moments: ReadonlyArray<Moment>
  readonly contacts: ReadonlyArray<Contact>
  /** Every move of the body, in order: when it leaves and lands, and the part its fact names. */
  readonly spans: ReadonlyArray<Span>
  readonly problems: ReadonlyArray<Problem.Problem>
  /** The state after each fact, in the script's order. */
  readonly states: ReadonlyArray<S>
  /** Every key of the body's moves on its time: what a contact sheet shows. */
  readonly keys: ReadonlyArray<Placed<S>>
}
