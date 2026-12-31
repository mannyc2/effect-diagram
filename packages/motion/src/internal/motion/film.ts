/**
 * The film loop, written once over a host's services: a frame is every line drawn at its time, placed in the page's
 * space and scrolled with it, under the camera. `perform` plays a film on a host in real time on the `Clock`; `record`
 * holds the page's time and, for each frame, shows it, performs the contacts due on it, steps the page's time to the
 * frame's and captures the result. Because the order is the library's, a contact lands on its own frame on every host,
 * and so does what the page does with it. The rules are the film's to give: a frame's time, the frame that first shows
 * a time and the one showing it once it has come (`timeOf`, `indexOf`, `indexAt`), and the input due on a frame
 * (`inputsOn`), so a cast that answers the film's input itself reads them rather than copies them.
 *
 * Off a host, a film plays as a timeline does: `framesOf` gives its own frames as scenes, paced on the `Clock` or
 * pulled, and `playOf` seeks it at any stream of times (`Motion.frames`, `Motion.play`). A timeline or a transition is
 * cast beside the lines, its camera folded into its groups so the film draws it as it draws itself.
 */
import * as Morph from "@effect-diagram/morph/Morph"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Units from "@effect-diagram/scene/Units"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Predicate from "effect/Predicate"
import type * as Rational from "effect/Rational"
import * as Stream from "effect/Stream"
import * as String from "effect/String"
import { AUDIT_CHECKS, type AuditOptions, byStart, fpsOf, type Run, runsOf, timesOf } from "./audit.ts"
import { type Cast, type Cue, type Film, type Frame, TypeId } from "./filmTypes.ts"
import { frameAt, frameAtOrAfter, frameMillis, frameNanos, onNanos, paced, rateOf, SIXTY } from "./frames.ts"
import { Capture, carriedTo, Input, PageClock, Screen } from "./hostTypes.ts"
import type { Point } from "./pageTypes.ts"
import { Frame as FrameNumber, isFact, type Line } from "./scriptTypes.ts"
import { copyId, type Finding, type Timeline, type Transition } from "./step.ts"
import { matrix } from "./view.ts"
import type { View } from "./viewTypes.ts"

class FilmImpl<R> extends Data.Class<Omit<Film<R>, "pipe" | TypeId>> implements Film<R> {
  readonly [TypeId]: TypeId = TypeId
}

/** Whether a value is a film: it carries the film brand. Total: any value may be asked. */
export const isFilm = (u: unknown): u is Film<unknown> => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/** How much of a scene's camera a root group takes: none in the viewport, else its parallax (1 when it gives none). */
const weightOf = (g: Scene.Group): number => (g.space === "viewport" ? 0 : g.parallax ?? 1)

/** The group that holds a root group's share of a folded camera. */
const lensOf = (weight: number): string => copyId("", weight === 1 ? "camera" : `camera-${weight}`)

/**
 * A scene with its camera folded into its groups, for a host that keeps only its own camera (`Scene.place`): each root
 * group that takes the camera hangs from a group holding its share of it, and the marks in no group from one holding
 * all of it, so the scene is drawn as its camera framed it.
 */
const unframed = (scene: Scene.Scene): Scene.Scene => {
  const { camera, ...rest } = scene
  if (camera === undefined) return scene
  const groups = scene.groups ?? []
  const taking = (g: Scene.Group) => g.parent === undefined && weightOf(g) > 0
  const loose = Array.some(scene.marks, (m) => m.group === undefined) ? [1] : []
  const weights = Array.dedupe([...loose, ...Array.map(Array.filter(groups, taking), weightOf)])
  return {
    ...rest,
    groups: [
      ...Array.map(
        weights,
        (w): Scene.Group => ({ id: lensOf(w), transform: Morph.blendTransforms([Geometry.ID, camera], [1 - w, w]) })
      ),
      ...Array.map(groups, (g) => (taking(g) ? { ...g, parent: lensOf(weightOf(g)) } : g))
    ],
    marks: Array.map(scene.marks, (m) => (m.group === undefined ? { ...m, group: lensOf(1) } : m))
  }
}

/** A timeline's or a transition's length in ms: 0 for one that is no length. */
const lengthOf = ({ durationMs }: Timeline | Transition): number =>
  Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0

/**
 * How a line or a timeline is cast: drawn in the frame's own space if `fixed`.
 * @stability unstable
 */
export interface CastOptions {
  /** Drawn in the frame's own space, not riding the page's scroll: a caption, a title. */
  readonly fixed?: boolean
}

/**
 * A line as one of a film's cast under another name, and drawn in the frame's own space if `fixed`: a line is a cast
 * as it is, under its actor's name, riding the page's scroll. A timeline (a `Motion.build` reveal) or a transition is
 * cast too, drawn at the film's time as it draws itself, its camera kept, with no moments and no contacts.
 */
export function castOf<S, R>(line: Line<S, R>, name: string, options?: CastOptions): Cast<R>
export function castOf(timeline: Timeline | Transition, name: string, options?: CastOptions): Cast<never>
export function castOf<S, R>(source: Line<S, R> | Timeline | Transition, name: string, options?: CastOptions): Cast<R> {
  if (!("durationMs" in source)) return { ...source, ...options, name }
  return {
    ...options,
    name,
    duration: Duration.millis(lengthOf(source)),
    moments: [],
    contacts: [],
    spans: [],
    scene: (time) => Effect.sync(() => unframed(source.sample(time))),
    point: () => Effect.succeedNone
  }
}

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
   * picture; or a map from the frame to the screen at a time in ms.
   */
  readonly camera?: Line<View, R> | ((ms: number) => Effect.Effect<Scene.Matrix, never, R>) | undefined
  /** The rate, when it is not the lines' own. */
  readonly rate?: Rational.Rational | undefined
}

/**
 * A film: lines drawn together, the first underneath, each in the page's space, riding its scroll. It lasts until
 * every line's last move ends, and through the frame of every contact.
 */
export const make = <R>({ camera, cast, height, scroll, width, ...options }: FilmOptions<R>): Film<R> => {
  const rate = options.rate ?? Option.getOrUndefined(Array.findFirst(cast, (c) => c.rate !== undefined))?.rate ?? SIXTY
  const cues = Array.sort(
    Array.flatMap(cast, (c) => Array.map(c.contacts, (contact): Cue => ({ ...contact, line: c.name }))),
    Order.mapInput(Order.Number, (c: Cue) => c.frame)
  )
  const views = typeof camera === "function" ? undefined : camera
  // Through the frame each contact is due on: one between two frames at a line's very end is due on the frame after.
  const ends = [
    ...Array.map([...cast, scroll, views], (line) => (line === undefined ? 0 : Duration.toMillis(line.duration))),
    ...Array.map(cues, (c) => frameMillis(rate, c.frame))
  ]
  return new FilmImpl<R>({
    rate,
    width,
    height,
    duration: Duration.millis(Math.max(0, ...ends)),
    cast,
    scroll: Option.map(Option.fromUndefinedOr(scroll), (line) => (time: number) => line.at(time)),
    camera: Option.map(Option.fromUndefinedOr(camera), (lens) =>
      typeof lens === "function"
        ? lens
        : (time: number, y: number) => Effect.map(lens.at(time), (view) => matrix(view, y, { width, height }))),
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
    return yield* shownAt(film, frameAt(film.rate, t), t)
  }
)

/** The film's picture at a time and the page's scroll then: every line at it, placed, scrolled, under the camera. */
const drawn = /*#__PURE__*/ Effect.fnUntraced(function*<R>(film: Film<R>, t: number) {
  const scroll = yield* Option.match(film.scroll, { onNone: () => Effect.succeed(0), onSome: (at) => at(t) })
  const camera = yield* Option.match(film.camera, {
    onNone: () => Effect.succeed(Geometry.ID),
    onSome: (at) => at(t, scroll)
  })
  let scene = Scene.empty(film.width, film.height)
  for (const member of film.cast) {
    const transform: Scene.Matrix = member.fixed === true ? Geometry.ID : [1, 0, 0, 1, 0, -scroll]
    const own = yield* member.scene(t)
    // The film is finished as one picture, as the first of its cast that has a finish is.
    const finish = scene.finish ?? own.finish
    scene = { ...Scene.place(scene, own, { id: member.name, transform }), ...(finish !== undefined && { finish }) }
  }
  const picture: Scene.Scene = { ...scene, camera }
  return { scene: picture, scroll }
})

/** What a host is shown at a time, as frame `index`. */
const shownAt = <R>(film: Film<R>, index: number, t: number) =>
  Effect.map(drawn(film, t), (d): Frame => ({ ...d, index, time: Duration.millis(t), cues: cuesOn(film, index) }))

// ── playing ──────────────────────────────────────────────────────────────────────────────────────────

/** How a timeline or a film is played as scenes: at a rate of its own unless given, and paced on the `Clock` or not. */
export interface PlayOptions {
  readonly fps?: Units.Fps | undefined
  readonly paced?: boolean | undefined
}

/** What plays: a picture at any time. */
type Playable<R> = Timeline | Transition | Film<R>

/** What plays, as its own rate, its last frame at a rate with the time that frame shows, and its picture at a time. */
const seekOf = <R>(self: Playable<R>) => {
  if (Predicate.hasProperty(self, TypeId)) {
    return {
      rate: self.rate,
      last: (rate: Rational.Rational) => {
        const index = frameAt(rate, Duration.toMillis(self.duration))
        return { index, time: frameMillis(rate, index) }
      },
      draw: (t: number) => Effect.map(drawn(self, t), (d) => d.scene)
    }
  }
  return {
    rate: SIXTY,
    // It shows the end itself, the settled scene. A length that is a frame's own time, as a float, ends on that frame.
    last: (rate: Rational.Rational) => ({ index: frameAtOrAfter(rate, onNanos(lengthOf(self))), time: lengthOf(self) }),
    draw: (t: number) => Effect.sync(() => self.sample(t))
  }
}

/**
 * Its frames as scenes, frame `i` at `i / rate` to its last: each a seek, due at its time on the `Clock` to the whole ms
 * or as fast as it is pulled.
 */
export const framesOf = <R>(self: Playable<R>, options?: PlayOptions): Stream.Stream<Scene.Scene, never, R> => {
  const seek = seekOf(self)
  const rate = Option.getOrElse(rateOf(options?.fps), () => seek.rate)
  const last = seek.last(rate)
  const indexes = Stream.range(0, last.index)
  return Stream.mapEffect(
    options?.paced === false ? indexes : paced(rate, indexes),
    (i) => seek.draw(i < last.index ? frameMillis(rate, i) : last.time),
    { concurrency: 1 }
  )
}

/** It driven by any stream of times in ms: each a seek, in the order the times come. */
export const playOf = <R, E, R2>(
  self: Playable<R>,
  times: Stream.Stream<number, E, R2>
): Stream.Stream<Scene.Scene, E, R | R2> => Stream.mapEffect(times, seekOf(self).draw, { concurrency: 1 })

/** How many frames a film has: every frame up to and including the one showing its end. */
export const length = <R>(film: Film<R>): number => seekOf(film).last(film.rate).index + 1

/**
 * The time of a frame, kept to the nanosecond: frame `index` at `rate` is at `index / rate` s, worked out from the
 * rate's integers, as a film times every frame it shows.
 */
export const timeOf = (rate: Rational.Rational, index: number): Duration.Duration =>
  Duration.nanos(frameNanos(rate, index))

/**
 * The frame that first shows a time (a number is ms): the first at or after it, at `rate`. A moment or a contact at
 * that time is on it, as the planner puts them, and a film sends a contact on it.
 */
export const indexOf = (rate: Rational.Rational, time: Duration.Input): FrameNumber =>
  FrameNumber.make(frameAtOrAfter(rate, Duration.toMillis(time)))

/**
 * The frame showing a time once it has come (a number is ms): the last at or before it, at `rate`; the frame a seek
 * of it draws.
 */
export const indexAt = (rate: Rational.Rational, time: Duration.Input): FrameNumber =>
  FrameNumber.make(frameAt(rate, Duration.toMillis(time)))

/**
 * What a film sends a host's input on a frame: the part held since an earlier frame carried to its point, then the
 * contacts due on the frame.
 * @stability unstable
 */
export interface Inputs {
  /** Where the held part is carried on this frame, sent first: a drag's move. None when nothing is held. */
  readonly move: Option.Option<Point>
  /** The contacts due on this frame, in order, sent after the move. */
  readonly cues: ReadonlyArray<Cue>
}

const isHeld = /*#__PURE__*/ isFact("Held")
const isDropped = /*#__PURE__*/ isFact("Dropped")

/**
 * The input a film sends on a frame, as `perform` and `record` send it to a host that takes input: the part held since
 * an earlier frame carried to its holder's named point (else where it was gripped), then each contact due on the
 * frame, in order. A cast that answers the film's input itself, as a page would, reads it here.
 */
export const inputsOn = /*#__PURE__*/ Effect.fn("effect-diagram/Film/inputsOn")(
  function*<R>(film: Film<R>, index: number) {
    const last = Array.findLast(film.cues, (c) => c.frame < index && (isHeld(c.fact) || isDropped(c.fact)))
    const held = Option.getOrUndefined(Option.filter(last, (c) => isHeld(c.fact)))
    const holder = Option.getOrUndefined(Array.findFirst(film.cast, (c) => c.name === held?.line))
    const move = held === undefined
      ? Option.none()
      : yield* carriedTo(holder, held, frameMillis(film.rate, index))
    const due: Inputs = { move, cues: cuesOn(film, index) }
    return due
  }
)

/** Shows frame `i` on the host in context and sends it the frame's input, when it takes any: the move, then the cues. */
const shownOn = /*#__PURE__*/ Effect.fnUntraced(function*<R>(film: Film<R>) {
  const screen = yield* Screen
  const input = yield* Effect.serviceOption(Input)
  return Effect.fnUntraced(function*(i: number) {
    const shown = yield* shownAt(film, i, frameMillis(film.rate, i))
    yield* screen.show(shown)
    if (Option.isNone(input)) return shown
    const { cues, move } = yield* inputsOn(film, i)
    if (Option.isSome(move)) yield* input.value.move(move.value)
    yield* Effect.forEach(cues, (cue) => input.value.perform(cue), { concurrency: 1, discard: true })
    return shown
  })
})

/**
 * Plays a film on a host in real time, paced on the `Clock`: each frame shown when it is due, and the contacts due on
 * it performed, if the host takes input.
 */
export const perform = /*#__PURE__*/ Effect.fn("effect-diagram/Film/perform")(function*<R>(film: Film<R>) {
  const show = yield* shownOn(film)
  yield* Stream.runForEach(paced(film.rate, Stream.range(0, length(film) - 1)), show)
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
    const show = yield* shownOn(film)
    const clock = yield* PageClock
    const capture = yield* Capture
    yield* clock.hold
    const one = (i: number) =>
      Effect.gen(function*() {
        const shown = yield* show(i)
        yield* clock.step(shown.time)
        return { frame: shown, image: yield* capture.capture(shown) }
      }).pipe(Effect.withSpan("effect-diagram/Film/record/frame", { attributes: { frame: i } }))
    return Stream.range(0, length(film) - 1).pipe(
      Stream.mapEffect(one, { concurrency: 1 }),
      Stream.ensuring(Effect.ignore(clock.release))
    )
  }))

// ── the audit of a film ──────────────────────────────────────────────────────────────────────────────

/** What a frame shows wrong: the text a viewer sees of each line, linted, each problem at its line (`/cast/<i>`). */
const looked = <R>(film: Film<R>, scene: Scene.Scene, lint: Scene.LintOptions) =>
  Array.flatMap(film.cast, (c, i) => {
    const own = (group = "") => group === c.name || String.startsWith(group, `${c.name}/`)
    const kept = Scene.filter(scene, (m) => Scene.isText(m) && own(m.group) && Scene.effectiveOpacity(scene, m) > 0)
    return Array.map(Scene.lint(kept, lint), (p) => ({ ...p, at: `/cast/${i}${p.at}` }))
  })

/** A run of looks as a finding: from the first frame's time to the last's, the frames said after the problem. */
const foundOver = (rate: Rational.Rational) => ({ first, last, problem }: Run): Finding => {
  const seconds = (ms: number) => Math.round(ms) / 1000
  const on = first === last
    ? `on frame ${frameAt(rate, first)} (${seconds(first)} s)`
    : `on frames ${frameAt(rate, first)} to ${frameAt(rate, last)} (${seconds(first)} to ${seconds(last)} s)`
  return { start: first, end: last, problem: { ...problem, message: `${problem.message}, ${on}` } }
}

/**
 * A film's problems with the frames they show on, in order of when they start: the checks of a timeline's audit, on
 * frames taken ten times a second (or at `fps`), on every line's moments and contacts and at both ends of each of its
 * moves, and the last; of the text a viewer sees there, which is drawn at some opacity and not wholly out of the frame.
 */
export const auditFilm = /*#__PURE__*/ Effect.fn("effect-diagram/Motion/audit")(
  function*<R>(film: Film<R>, options?: AuditOptions) {
    const { height, rate, width } = film
    const safeArea = options?.safeArea ?? { x: 0, y: 0, width, height }
    const lint: Scene.LintOptions = { minText: options?.minText, safeArea, checks: AUDIT_CHECKS, inFrame: true }
    const edges = Array.flatMap(film.cast, (c) => [
      ...Array.map([...c.moments, ...c.contacts], (m) => m.time),
      ...Array.flatMap(c.spans, (s) => [s.start, s.end])
    ])
    const times = timesOf(Duration.toMillis(film.duration), fpsOf(options?.fps), Array.map(edges, Duration.toMillis))
    const last = length(film) - 1
    // A time is kept to the ns, as a frame's is: 32 / 30 s is a hair before frame 32's time as a float.
    const frames = Array.map(times, (t) => Math.min(last, frameAtOrAfter(rate, onNanos(t))))
    const samples = yield* Effect.forEach(
      Array.map(Array.dedupe(frames), (i) => frameMillis(rate, i)),
      (at) => Effect.map(drawn(film, at), ({ scene }) => ({ at, problems: looked(film, scene, lint) })),
      { concurrency: 1 }
    )
    return Array.sort(Array.map(runsOf(samples), foundOver(rate)), byStart)
  }
)
