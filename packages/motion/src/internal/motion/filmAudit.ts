/**
 * A film checked as it plays (DESIGN-3 §16), with the checks a timeline's audit makes: frames taken ten times a second
 * (or at `fps`), on every line's moments and contacts and at both ends of each of its moves, and the last; each drawn
 * as the film shows it, and the text a viewer sees there checked for being too small to read or outside the safe area
 * (the whole frame unless given). A film's lines are drawn on a page larger than its frame, so text wholly out of the
 * frame, or not drawn at all, shows nothing to read and is not checked: text the frame cuts is. Each problem is at its
 * line (`/cast/<i>`, then the part) and says the frames it shows on.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Order from "effect/Order"
import * as Rational from "effect/Rational"
import * as String from "effect/String"
import { type AuditOptions, fpsOf, type Run, runsOf } from "./audit.ts"
import { sceneAt } from "./film.ts"
import type { Film } from "./filmTypes.ts"
import { frameAt, frameAtOrAfter, frameCount, frameMillis, onNanos } from "./frames.ts"
import type { Finding } from "./motionTypes.ts"

/**
 * The frames to look at, in order, each once: the frame showing every `1 / fps` s (every frame, at the film's rate or
 * more), the first showing each moment, contact and end of a move of every line, and the last.
 */
const looksOf = <R>(film: Film<R>, fps: number): ReadonlyArray<number> => {
  const millis = Duration.toMillis(film.duration)
  const end = Number.isFinite(millis) && millis > 0 ? millis : 0
  const last = frameCount(film.rate, end) - 1
  // A tick's time is kept to the ns, as a frame's is: 32 / 30 s is a hair before frame 32's time as a float.
  const ticks = fps >= Rational.toNumberUnsafe(film.rate)
    ? Array.makeBy(last + 1, (i) => i)
    : Array.makeBy(Math.floor((end * fps) / 1000) + 1, (k) => frameAt(film.rate, onNanos((k * 1000) / fps)))
  const keys = Array.flatMap(film.cast, (c) => [
    ...Array.map(c.moments, (m) => m.time),
    ...Array.map(c.contacts, (contact) => contact.time),
    ...Array.flatMap(c.spans, (s) => [s.start, s.end])
  ])
  const keyed = Array.map(keys, (t) => Math.min(last, frameAtOrAfter(film.rate, Duration.toMillis(t))))
  return Array.dedupe(Array.sort([...ticks, ...keyed, last], Order.Number))
}

/** Whether some of a box is inside the frame. */
const meets = (b: Scene.Box, width: number, height: number): boolean =>
  b.x < width && b.y < height && b.x + b.width > 0 && b.y + b.height > 0

/** The text a viewer sees in a frame's picture: drawn at some opacity, and some of it inside the frame. */
const seenText = <R>(film: Film<R>, scene: Scene.Scene): ReadonlySet<Scene.Mark> =>
  new Set(Array.filter(scene.marks, (m) =>
    m._tag === "Text" && Scene.effectiveOpacity(scene, m) > 0 &&
    meets(Scene.extent({ ...scene, marks: [m] }), film.width, film.height)))

/** Whether a mark of a film's picture is a line's: placed under the line's name, as `Scene.place` puts it. */
const ofLine = (name: string) => (m: Scene.Mark): boolean =>
  m.group !== undefined && (m.group === name || String.startsWith(m.group, `${name}/`))

/** What a frame shows: the text a viewer sees of each line, linted, each problem at its line. */
const looked = <R>(film: Film<R>, scene: Scene.Scene, lint: Scene.LintOptions) => {
  const seen = seenText(film, scene)
  return Array.flatMap(film.cast, (c, i) => {
    const mine = ofLine(c.name)
    const kept = Scene.filter(scene, (m) => seen.has(m) && mine(m))
    return kept.marks.length === 0 ? [] : Array.map(Scene.lint(kept, lint), (p) => ({ ...p, at: `/cast/${i}${p.at}` }))
  })
}

/** Earliest first. */
const byStart: Order.Order<Finding> = /*#__PURE__*/ Order.mapInput(Order.Number, (f) => f.start)

/** A time in seconds, to the ms. */
const seconds = (ms: number): string => `${Math.round(ms) / 1000}`

/** A run of frames as a finding: from the first frame's time to the last's, the frames said after the problem. */
const foundOver = <R>(film: Film<R>) => (run: Run<number>): Finding => {
  const [start, end] = [frameMillis(film.rate, run.first), frameMillis(film.rate, run.last)]
  const on = run.first === run.last
    ? `on frame ${run.first} (${seconds(start)} s)`
    : `on frames ${run.first} to ${run.last} (${seconds(start)} to ${seconds(end)} s)`
  return { start, end, problem: { ...run.problem, message: `${run.problem.message}, ${on}` } }
}

/**
 * A film's problems with the frames they show on: text a viewer sees under `minText` as drawn, or outside the safe
 * area; in order of when they start.
 */
export const auditFilm = /*#__PURE__*/ Effect.fn("effect-diagram/Motion/audit")(
  function*<R>(film: Film<R>, options?: AuditOptions) {
    const frame = { x: 0, y: 0, width: film.width, height: film.height }
    const lint: Scene.LintOptions = { minText: options?.minText, safeArea: options?.safeArea ?? frame }
    const samples = yield* Effect.forEach(
      looksOf(film, fpsOf(options?.fps)),
      (i) =>
        Effect.map(
          sceneAt(film, frameMillis(film.rate, i)),
          (scene) => ({ at: i, problems: looked(film, scene, lint) })
        ),
      { concurrency: 1 }
    )
    return Array.sort(Array.map(runsOf(samples), foundOver(film)), byStart)
  }
)
