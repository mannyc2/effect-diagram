/**
 * The film loop, written once over a host's services (DESIGN-3 §15): a frame is every line drawn at its time, placed
 * in the page's space and scrolled with it, under the camera. `perform` plays a film on a host in real time on the
 * `Clock`; `record` holds the page's time and, for each frame, shows it, performs the contacts due on it, steps the
 * page's time to the frame's and captures the result. Because the order is the library's, a contact lands on its own
 * frame on every host, and so does what the page does with it.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Pipeable from "effect/Pipeable"
import * as Rational from "effect/Rational"
import * as Ref from "effect/Ref"
import * as Stream from "effect/Stream"
import type { Cast, Cue, Film, Frame } from "./filmTypes.ts"
import { frameAt, frameCount, frameMillis } from "./frames.ts"
import { Capture, Input, PageClock, Screen } from "./hostTypes.ts"
import type { Line } from "./scriptTypes.ts"
import type { Point } from "./stageTypes.ts"
import { matrix } from "./view.ts"
import type { View } from "./viewTypes.ts"

const IDENTITY: Scene.Matrix = [1, 0, 0, 1, 0, 0]

class FilmImpl<R> extends Pipeable.Class implements Film<R> {
  readonly rate: Rational.Rational
  readonly width: number
  readonly height: number
  readonly duration: Duration.Duration
  readonly cast: ReadonlyArray<Cast<R>>
  readonly scroll: Option.Option<(time: number) => Effect.Effect<number, never, R>>
  readonly camera: Option.Option<(time: number, scroll: number) => Effect.Effect<Scene.Matrix, never, R>>
  readonly cues: ReadonlyArray<Cue>
  constructor(fields: Omit<Film<R>, "pipe">) {
    super()
    this.rate = fields.rate
    this.width = fields.width
    this.height = fields.height
    this.duration = fields.duration
    this.cast = fields.cast
    this.scroll = fields.scroll
    this.camera = fields.camera
    this.cues = fields.cues
  }
}

/**
 * A line as one of a film's cast under another name, and drawn in the frame's own space if `fixed`: a line is a cast
 * as it is, under its actor's name, riding the page's scroll.
 */
export const castOf = <S, R>(line: Line<S, R>, name: string, options?: { readonly fixed?: boolean }): Cast<R> => ({
  name,
  rate: line.rate,
  duration: line.duration,
  moments: line.moments,
  contacts: line.contacts,
  spans: line.spans,
  ...(options?.fixed === true ? { fixed: true } : {}),
  scene: line.scene,
  point: line.point
})

/**
 * What a film is made of: its lines in drawing order, the frame's size, and the page's scroll and camera.
 * @stability unstable
 */
export interface FilmOptions<R> {
  /** Lines, or anything drawn at a time: a line is drawn by its actor. */
  readonly cast: ReadonlyArray<Cast<R>>
  readonly width: number
  readonly height: number
  /** The page's scroll, as a line of numbers: document px from its top. */
  readonly scroll?: Line<number, R> | undefined
  /**
   * The camera: its line of views (`View.plan`), drawn as the crop each view takes of the frame, kept inside the
   * picture; or a map from the frame to the screen at a time.
   */
  readonly camera?: Line<View, R> | ((time: number) => Effect.Effect<Scene.Matrix, never, R>) | undefined
  /** The rate, when it is not the lines' own. */
  readonly rate?: Rational.Rational | undefined
}

/** A film: lines drawn together, the first underneath, each in the page's space, riding its scroll. */
export const make = <R>(options: FilmOptions<R>): Film<R> => {
  const cast = options.cast
  const rate = options.rate ?? Option.getOrUndefined(Array.findFirst(cast, (c) => c.rate !== undefined))?.rate
  const scroll = options.scroll
  const camera = options.camera
  // The film lasts until every line's last move ends: the cast's, the scroll's, and a camera line's.
  const ends = [
    ...Array.map(cast, (c) => Duration.toMillis(c.duration)),
    scroll === undefined ? 0 : Duration.toMillis(scroll.duration),
    camera === undefined || typeof camera === "function" ? 0 : Duration.toMillis(camera.duration)
  ]
  const cues = Array.sort(
    Array.flatMap(cast, (c) => Array.map(c.contacts, (contact): Cue => ({ ...contact, line: c.name }))),
    (a: Cue, b: Cue) => (a.frame < b.frame ? -1 : a.frame > b.frame ? 1 : 0)
  )
  return new FilmImpl<R>({
    rate: rate ?? Rational.makeUnsafe(60n, 1n),
    width: options.width,
    height: options.height,
    duration: Duration.millis(Math.max(0, ...ends)),
    cast,
    scroll: Option.fromNullishOr(scroll).pipe(Option.map((line) => (time: number) => line.at(time))),
    camera: Option.fromNullishOr(camera).pipe(Option.map((lens) => {
      if (typeof lens === "function") return (time: number) => lens(time)
      const frame = { width: options.width, height: options.height }
      return (time: number, scroll: number) => Effect.map(lens.at(time), (view) => matrix(view, scroll, frame))
    })),
    cues
  })
}

/** The contacts due on a frame. */
const cuesOn = <R>(film: Film<R>, index: number): ReadonlyArray<Cue> =>
  Array.filter(film.cues, (c) => c.frame === index)

/** Draws one time: every line at it, placed in the page's space, scrolled, under the camera. */
export const frame = /*#__PURE__*/ Effect.fn("effect-diagram/Film/frame")(
  function*<R>(film: Film<R>, time: Duration.Input) {
    const t = Duration.toMillis(Duration.fromInputUnsafe(time))
    return yield* frameAtTime(film, frameAt(film.rate, t), t)
  }
)

const frameAtTime = /*#__PURE__*/ Effect.fnUntraced(function*<R>(film: Film<R>, index: number, t: number) {
  const scroll = yield* Option.match(film.scroll, { onNone: () => Effect.succeed(0), onSome: (at) => at(t) })
  const camera = yield* Option.match(film.camera, {
    onNone: () => Effect.succeed(IDENTITY),
    onSome: (at) => at(t, scroll)
  })
  let scene = Scene.empty(film.width, film.height)
  for (const member of film.cast) {
    const transform: Scene.Matrix = member.fixed === true ? IDENTITY : [1, 0, 0, 1, 0, -scroll]
    scene = Scene.place(scene, yield* member.scene(t), { id: member.name, transform })
  }
  const shown: Frame = {
    index,
    time: Duration.millis(t),
    scene: { ...scene, camera },
    scroll,
    poses: [],
    cues: cuesOn(film, index)
  }
  return shown
})

/** The frame at index `i`, at its exact time. */
const frameOf = <R>(film: Film<R>, i: number) => frameAtTime(film, i, frameMillis(film.rate, i))

/** The point a held part is carried by on a frame: the holder's named point, else where it was gripped. */
const heldPoint = <R>(film: Film<R>, held: Cue, t: number): Effect.Effect<Point | undefined, never, R> => {
  const member = Array.findFirst(film.cast, (c) => c.name === held.line)
  if (Option.isNone(member) || held.with === undefined) return Effect.succeed(held.point)
  return Effect.map(member.value.point(t, held.with), (p) => Option.getOrElse(p, () => held.point))
}

/** Sends a frame's input: the held point first (a drag's move), then each contact due, in order. */
const sendInput = /*#__PURE__*/ Effect.fnUntraced(function*<R>(
  film: Film<R>,
  shown: Frame,
  input: Option.Option<Input["Service"]>,
  held: Ref.Ref<Option.Option<Cue>>
) {
  if (Option.isNone(input)) return
  const holding = yield* Ref.get(held)
  if (Option.isSome(holding) && holding.value.frame < shown.index) {
    const point = yield* heldPoint(film, holding.value, Duration.toMillis(shown.time))
    if (point !== undefined) yield* input.value.move(point)
  }
  for (const cue of shown.cues) {
    yield* input.value.perform(cue)
    if (cue.fact._tag === "Held") yield* Ref.set(held, Option.some(cue))
    if (cue.fact._tag === "Dropped") yield* Ref.set(held, Option.none())
  }
})

/** How many frames a film has: every frame up to and including the one showing its end. */
export const length = <R>(film: Film<R>): number => frameCount(film.rate, Duration.toMillis(film.duration))

/**
 * Plays a film on a host in real time, paced on the `Clock`: each frame shown when it is due, and the contacts due on
 * it performed, if the host takes input.
 */
export const perform = /*#__PURE__*/ Effect.fn("effect-diagram/Film/perform")(function*<R>(film: Film<R>) {
  const screen = yield* Screen
  const input = yield* Effect.serviceOption(Input)
  const held = yield* Ref.make(Option.none<Cue>())
  const start = yield* Clock.currentTimeMillis
  const n = length(film)
  for (let i = 0; i < n; i++) {
    const now = yield* Clock.currentTimeMillis
    yield* Effect.sleep(Duration.millis(Math.max(0, start + Math.round(frameMillis(film.rate, i)) - now)))
    const shown = yield* frameOf(film, i)
    yield* screen.show(shown)
    yield* sendInput(film, shown, input, held)
  }
})

/**
 * Records a film from a host: holds the page's own time, and for each frame shows it, performs the contacts due on
 * it, steps the page's time to the frame's and captures the page as shown. A contact is sent before the step, as a
 * frame shows what happened since the one before it: the page answers it over the step, so what it does with a
 * press (a tab lit, a result shown) is on the press's own frame as far as the page's own time allows, not the next.
 * The page's time is let go when the stream ends.
 */
export const record = <R>(film: Film<R>) =>
  Stream.unwrap(Effect.gen(function*() {
    const [screen, clock, capture] = [yield* Screen, yield* PageClock, yield* Capture]
    const input = yield* Effect.serviceOption(Input)
    const held = yield* Ref.make(Option.none<Cue>())
    yield* clock.hold
    const one = (i: number) =>
      Effect.gen(function*() {
        const shown = yield* frameOf(film, i)
        yield* screen.show(shown)
        yield* sendInput(film, shown, input, held)
        yield* clock.step(shown.time)
        const image = yield* capture.capture(shown)
        return { frame: shown, image }
      }).pipe(Effect.withSpan("effect-diagram/Film/record/frame", { attributes: { frame: i } }))
    return Stream.range(0, length(film) - 1).pipe(
      Stream.mapEffect(one, { concurrency: 1 }),
      Stream.ensuring(Effect.ignore(clock.release))
    )
  }))
