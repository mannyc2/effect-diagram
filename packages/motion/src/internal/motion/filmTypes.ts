/**
 * A film as `Film` shares it with its implementation: lines drawn together at a time, the page's scroll and the
 * camera's view among them, and what a host is shown each frame. The public `Film` re-exports these.
 */
import type * as Scene from "@effect-diagram/scene/Scene"
import type * as Duration from "effect/Duration"
import type * as Effect from "effect/Effect"
import type * as Option from "effect/Option"
import type * as Pipeable from "effect/Pipeable"
import type * as Rational from "effect/Rational"
import type { Contact, Moment, Span } from "./scriptTypes.ts"
import type { Point } from "./stageTypes.ts"

/**
 * One line of a film, its state type hidden: drawn at a time, and the point it names at a time. A line is one.
 * @stability unstable
 */
export interface Cast<R = never> {
  readonly name: string
  /** Its frame rate, when it was planned at one. */
  readonly rate?: Rational.Rational | undefined
  readonly duration: Duration.Duration
  readonly moments: ReadonlyArray<Moment>
  readonly contacts: ReadonlyArray<Contact>
  /** Its moves: when each leaves and lands, and the part its fact names. */
  readonly spans: ReadonlyArray<Span>
  /** Whether it is drawn in the frame's own space, not riding the page's scroll: a caption, a title. */
  readonly fixed?: boolean | undefined
  /** Its drawing at a time, in the stage's space. */
  readonly scene: (time: number) => Effect.Effect<Scene.Scene, never, R>
  /** Its named point at a time, in the stage's space: what a held part is carried by. */
  readonly point: (time: number, name: string) => Effect.Effect<Option.Option<Point>, never, R>
}

/** A contact of a film: whose line made it. */
export interface Cue extends Contact {
  readonly line: string
}

/**
 * A film's brand: an own string key every film carries. `Film.isFilm` checks it.
 * @stability unstable
 */
export const TypeId = "~effect-diagram/motion/Film" as const

/**
 * A film's brand, as a type.
 * @stability unstable
 */
export type TypeId = typeof TypeId

/**
 * Lines drawn together: what a host shows, a frame at a time.
 * @stability unstable
 */
export interface Film<R = never> extends Pipeable.Pipeable {
  /** The brand `Film.isFilm` checks. */
  readonly [TypeId]: TypeId
  readonly rate: Rational.Rational
  /** The frame's size, in the stage's px. */
  readonly width: number
  readonly height: number
  readonly duration: Duration.Duration
  /** Drawn in order, the first underneath. */
  readonly cast: ReadonlyArray<Cast<R>>
  /** The page's scroll at a time (document px from its top); none when the page doesn't scroll. */
  readonly scroll: Option.Option<(time: number) => Effect.Effect<number, never, R>>
  /** The camera's map from the frame to the screen at a time, the page scrolled; the identity with no camera. */
  readonly camera: Option.Option<(time: number, scroll: number) => Effect.Effect<Scene.Matrix, never, R>>
  /** Every contact, in order of its frame. */
  readonly cues: ReadonlyArray<Cue>
}

/** An element of the page held in a pose by the film: moved, turned or scaled about its box. */
export interface ElementPose {
  readonly part: string
  readonly transform: Scene.Matrix
}

/** What a host is shown on a frame. */
export interface Frame {
  readonly index: number
  readonly time: Duration.Duration
  /**
   * The film's picture: every line drawn and placed, in the viewport's space, over the page. Its camera is the view:
   * a host that draws the lines over a live page shows them without it, and crops what it captures by it.
   */
  readonly scene: Scene.Scene
  /** The page's scroll, document px from its top. */
  readonly scroll: number
  readonly poses: ReadonlyArray<ElementPose>
  /** The contacts due on this frame, in order. */
  readonly cues: ReadonlyArray<Cue>
}

/** A frame as recorded: what was shown, and the page as captured. */
export interface Captured {
  readonly frame: Frame
  readonly image: Uint8Array
}
