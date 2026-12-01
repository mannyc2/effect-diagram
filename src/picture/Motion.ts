/**
 * Motion from the picture on screen to a new one: a drag's drop, its change of branch, or a change from outside
 * such as putting a figure back. A plan matches the two pictures' marks by id, then by the data row they draw, and a
 * frame is the plan at the eased share of its time gone, so a part that turns turns, a part in one picture fades in or
 * out, and every line follows. A presenter draws a frame at each frame of the screen until the time is up. It's in the
 * core, so a page blends two pictures with nothing of the drag entry, which takes its Easing and Transition from here.
 *
 * @since 0.1.0
 */
import { Function, Match, Number as Num, Predicate } from "effect"
import * as Mark from "../model/Mark.ts"
import type { Picture } from "../model/Mark.ts"
import type * as S from "../internal/picture/MotionSchema.ts"
import * as PictureOps from "./Picture.ts"

// The types are MotionSchema's, taken as types only, so a page that draws a frame loads none of the Schemas.

/**
 * How a motion eases: by name, `cubic-out`, `elastic-out` or `linear`, or as a curve given as data.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Easing = typeof S.Easing.Type

/**
 * An easing given as data, a Bézier or a line through points.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Curve = typeof S.Curve.Type

/**
 * How a picture moves to another: for how long, in milliseconds, and how it eases.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Transition = typeof S.Transition.Type

/**
 * What a change takes where nothing says otherwise: a fifth of a second, easing out.
 *
 * @stability stable
 * @category constants
 * @since 0.1.0
 */
export const TRANSITION: Transition = { duration: 200, easing: "cubic-out" }

/**
 * Two values the same in every field: whether a mark changed between two pictures, and whether a drag's state did.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => same(Reflect.get(a, key), Reflect.get(b, key)))
}

const TAU = 2 * Math.PI
const PERIOD = 0.3 / TAU
const SHIFT = Math.asin(1) * PERIOD

const clamp = /* @__PURE__ */ Num.clamp({ minimum: 0, maximum: 1 })

/** One coordinate of a cubic Bézier from 0 to 1 through a and b, at t. */
const bezier = (a: number, b: number, t: number): number => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t

/** How far along a curve is at a share of its time: a Bézier's y where its x is the share, found by halving 40 times. */
const curveAt = (curve: Curve, share: number): number => {
  if (curve.kind === "points") {
    const values = curve.values
    if (values.length < 2) return values[0] ?? share
    const at = share * (values.length - 1)
    const index = Math.min(values.length - 2, Math.floor(at))
    const [start, end] = [values[index] ?? 0, values[index + 1] ?? 0]
    return start + (end - start) * (at - index)
  }
  const [x1, x2] = [clamp(curve.x1), clamp(curve.x2)]
  let [low, high] = [0, 1]
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2
    if (bezier(x1, x2, middle) < share) low = middle
    else high = middle
  }
  return bezier(curve.y1, curve.y2, (low + high) / 2)
}

/**
 * How far along an easing is at a share of its time, from 0 to 1. Elastic-out overshoots, as d3's does.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const ease = (easing: Easing, t: number): number => {
  const share = clamp(t)
  if (typeof easing !== "string") return share >= 1 ? 1 : share <= 0 ? 0 : curveAt(easing, share)
  switch (easing) {
    case "linear":
      return share
    case "cubic-out":
      return 1 - Math.pow(1 - share, 3)
    case "elastic-out":
      return share >= 1 ? 1 : 1 - (Math.pow(2, -10 * share) - 0.0009765625) * 1.0009775171065494 * Math.sin((share + SHIFT) / PERIOD)
  }
}

/** How far an eased share is past 0 or 1, and less than nothing between them. */
const past = (eased: number): number => Math.max(eased - 1, -eased)

/** How far a cubic Bézier from 0 to 1 through a and b goes past its ends: where its slope, p t² + q t + r, is flat. */
const bezierPast = (a: number, b: number): number => {
  const [p, q, r] = [9 * a - 9 * b + 3, 6 * b - 12 * a, 3 * a]
  const root = Math.sqrt(q * q - 4 * p * r)
  const flat = Math.abs(p) < 1e-12 ? [-r / q] : [(-q - root) / (2 * p), (-q + root) / (2 * p)]
  return Math.max(0, ...flat.filter((t) => t > 0 && t < 1).map((t) => past(bezier(a, b, t))))
}

/** How far elastic-out swings past 1: the farthest of a thousand of its shares, narrowed around it by thirds. */
const elasticPast = (): number => {
  const at = (share: number): number => past(ease("elastic-out", share))
  let best = 0
  for (let share = 1; share < 1000; share++) if (at(share / 1000) > at(best / 1000)) best = share
  let [low, high] = [(best - 1) / 1000, (best + 1) / 1000]
  for (let step = 0; step < 80; step++) {
    const [left, right] = [low + (high - low) / 3, high - (high - low) / 3]
    if (at(left) < at(right)) low = left
    else high = right
  }
  return Math.max(at(best / 1000), at((low + high) / 2))
}

/**
 * How far past its ends an easing goes, as a share of the way: nothing for one that keeps between them, as linear
 * and cubic-out do, and for elastic-out, or a curve whose handles or points are past 0 or 1, the farthest it swings.
 * A mark inside the frame at both ends of its way stays inside it grown, each side, by this share of the way.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const overshoot = (easing: Easing): number =>
  Match.value(easing).pipe(
    Match.when("elastic-out", () => elasticPast()),
    Match.when(Match.string, () => 0),
    Match.discriminatorsExhaustive("kind")({
      points: ({ values }) => Math.max(0, ...values.map(past)),
      bezier: ({ y1, y2 }) => bezierPast(y1, y2)
    })
  )

const place = (value: number): number => Math.round(value * 10000) / 10000

/**
 * The timing function CSS eases by as `ease` does, for a presenter that has the browser move a part. Cubic-out is
 * the curve cubic-bezier(1/3, 1, 2/3, 1); elastic-out overshoots, which no Bézier can, so it's linear() through 41
 * of its points.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const cssEasing = (easing: Easing): string =>
  Match.value(easing).pipe(
    Match.when("linear", () => "linear"),
    Match.when("cubic-out", () => "cubic-bezier(0.3333, 1, 0.6667, 1)"),
    Match.when("elastic-out", (name) => `linear(${Array.from({ length: 41 }, (_, at) => place(ease(name, at / 40))).join(", ")})`),
    Match.discriminatorsExhaustive("kind")({
      bezier: ({ x1, y1, x2, y2 }) => `cubic-bezier(${[x1, y1, x2, y2].map(place).join(", ")})`,
      points: ({ values }) => `linear(${values.map(place).join(", ")})`
    })
  )

/**
 * One mark's part in a motion: in both pictures, where it may be the same in each, only in the new one, or only in the old.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Track = typeof S.Track.Type

/**
 * What `plan` gives: the transition, the picture on screen and the one it ends on, and each mark's part in the
 * motion.
 *
 * @stability stable
 * @category models
 * @since 0.1.0
 */
export type Plan = typeof S.Plan.Type

/**
 * What moves from the picture on screen to the next, mark by mark, matched by id as Picture.lerp matches them, and
 * then by row: a mark only the new picture has stays as the first mark of its `row` only the old picture has, in the
 * order the old one draws them, under its new id, so a bar becomes its own wedge, and a row's marks past the other
 * picture's count of them come or go. A mark going under an id a frame gives a crossfade's words, as words alone in
 * a frame of another plan are, goes under another, so a frame draws each id once. Data-first or in a pipe, from the
 * picture on screen.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const plan: {
  (to: Picture, transition: Transition): (from: Picture) => Plan
  (from: Picture, to: Picture, transition: Transition): Plan
} = /* @__PURE__ */ Function.dual(3, (from: Picture, to: Picture, transition: Transition): Plan => {
  const before = PictureOps.byId(from)
  const after = PictureOps.byId(to)
  // The marks that go, by the row each draws, in the old picture's order, so a mark that comes stays as the first
  // of its row. A Map, since a row may be any name, "constructor" too.
  const rows = new Map<string, Array<Mark.Mark>>()
  for (const mark of from.marks) {
    if (mark.row === undefined || after.has(mark.id)) continue
    const going = rows.get(mark.row)
    if (going === undefined) rows.set(mark.row, [mark])
    else going.push(mark)
  }
  const paired = new Set<Mark.Mark>()
  const tracks: Array<Track> = []
  const taken = new Set(after.keys())
  for (const mark of to.marks) {
    const row = before.has(mark.id) || mark.row === undefined ? undefined : rows.get(mark.row)?.shift()
    if (row !== undefined) paired.add(row)
    const old = before.get(mark.id) ?? (row === undefined ? undefined : { ...row, id: mark.id })
    tracks.push(old === undefined ? { kind: "enters", to: mark } : { kind: "stays", from: old, to: mark, isChanged: !same(old, mark) })
    if (old !== undefined && !same(old.words, mark.words)) taken.add(`${mark.id}:was`).add(`${mark.id}:now`)
  }
  for (const mark of from.marks) {
    if (after.has(mark.id) || paired.has(mark)) continue
    let id = mark.id
    while (taken.has(id)) id = `${id}~`
    taken.add(id)
    tracks.push({ kind: "leaves", from: id === mark.id ? mark : { ...mark, id } })
  }
  return { transition, from, to, tracks }
})

/** Whether a call's first value is a plan, so the call is data-first: a share or an order is never one. */
const isPlan = (value: unknown): value is Plan => Predicate.hasProperty(value, "tracks")

const isPartOf = (part: string, id: string): boolean => part !== "" && (id === part || id.startsWith(`${part}:`))

/** A track's share of its own time at a share of the plan's: none before its span starts, all of it once it ends. */
const within = (span: Track["span"], share: number): number => {
  if (span === undefined) return share
  const [start, end] = span
  return end <= start ? (share >= start ? 1 : 0) : clamp((share - start) / (end - start))
}

/**
 * A part's words alone, as a crossfade draws them: in the part's tone in its own picture, and in the box and turn
 * of the part on screen, `at`. They have an id of their own and are part of nothing, so no presenter takes them
 * for the part itself, and no reader presses them. None where the part has no words or they've faded out.
 */
const wordsAlone = (own: Mark.Mark, at: Mark.Mark, id: string, opacity: number): ReadonlyArray<Mark.Mark> => {
  const { shape, fill, words, role, kind, ink, style } = own
  if (words === undefined || opacity <= 0) return []
  const { turn, scale } = at
  const alone: Mark.Mark = {
    id,
    role,
    of: [],
    shape: { type: "text", ...Mark.shapeBox(at.shape) },
    words,
    // Words alone are drawn in their fill: text's own fill is its words' tone, and anything else's isn't.
    ...(shape.type === "text" && fill !== undefined ? { fill } : {}),
    ...(kind === undefined ? {} : { kind }),
    ...(ink === undefined ? {} : { ink }),
    ...(style === undefined ? {} : { style }),
    ...(turn === undefined ? {} : { turn }),
    ...(scale === undefined ? {} : { scale }),
    ...(at.opacity === undefined ? {} : { opacity: at.opacity })
  }
  return [Mark.fade(alone, opacity)]
}

/**
 * A part that stays, at its eased share of the way. Words can't blend, so where a part's words change its shape
 * blends with no words, and the words crossfade over it: the old fade out as `<id>:was` and the new fade in as
 * `<id>:now`. A card's words (a mark with `card: true`, as a graph's node labels are) change once, halfway, as
 * they do in an SVG string too: a board or a drag draws the page's own card from the mark, which words alone
 * beside it would leave blank or draw twice. A part held is the new picture's own, so it stays under the pointer.
 */
const stays = (track: Extract<Track, { kind: "stays" }>, eased: number, held: string): ReadonlyArray<Mark.Mark> => {
  if (!track.isChanged || isPartOf(held, track.to.id)) return [track.to]
  const blended = Mark.lerp(track.from, track.to, eased)
  if (track.to.card === true || same(track.from.words, track.to.words)) return [blended]
  const share = clamp(eased)
  const { words: _words, ...bare } = blended
  return [bare, ...wordsAlone(track.from, blended, `${track.to.id}:was`, 1 - share), ...wordsAlone(track.to, blended, `${track.to.id}:now`, share)]
}

/** A line drawn on to a share of its own drawn share, held to 0 to 1, as an easing that overshoots goes past them. */
const drawn = (mark: Mark.Mark, share: number): Mark.Mark => ({ ...mark, trace: clamp(share) * (mark.trace ?? 1) })

/** How much of a traced line's time its filled head takes to come in at its end, or to go first. */
const HEAD = 0.25

/** A path with a fill, such as a line's head, which a dash can't draw on. */
const filled = (mark: Mark.Mark): boolean => mark.fill !== undefined && mark.fill !== "none"

/**
 * A mark of a traced part as it comes, a share of the way: a line drawn on; a filled path, a line's head, faded in
 * over the last quarter, as the line reaches it; anything else faded in.
 */
const tracedIn = (mark: Mark.Mark, share: number): Mark.Mark =>
  mark.shape.type !== "path" ? Mark.fade(mark, share) : filled(mark) ? Mark.fade(mark, clamp((share - (1 - HEAD)) / HEAD)) : drawn(mark, share)

/** A mark of a traced part as it goes, a share of the way: a line drawn off, its filled head going over the first quarter, anything else faded out. */
const tracedOut = (mark: Mark.Mark, share: number): Mark.Mark =>
  mark.shape.type !== "path" ? Mark.fade(mark, 1 - share) : filled(mark) ? Mark.fade(mark, clamp(1 - share / HEAD)) : drawn(mark, 1 - share)

/**
 * The picture a plan shows at a share of its time, from 0 to 1, and the new picture itself once the time is up,
 * or at once for a plan with no time. It has the new picture's order, and the larger of the two pictures' sizes
 * until the time is up, so a part going is drawn where it was. Each part that changes is blended from where it
 * was, as Mark.blend blends it, with its words crossfaded where they change; a part coming in fades in, and a part
 * going fades out, drawn after the rest, each in its own span and by its own easing where it has them, and a line
 * whose track traces it is drawn on from its start as it comes and off toward its start as it goes, its filled
 * head coming over the last quarter and going over the first. Data-first or in a pipe.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const frame: {
  (share: number, held?: string): (motion: Plan) => Picture
  (motion: Plan, share: number, held?: string): Picture
} = /* @__PURE__ */ Function.dual((args) => isPlan(args[0]), (motion: Plan, share: number, held = ""): Picture => {
  if (share >= 1 || motion.transition.duration <= 0) return motion.to
  const marks = motion.tracks.flatMap((track): ReadonlyArray<Mark.Mark> => {
    const eased = ease(track.easing ?? motion.transition.easing, within(track.span, share))
    switch (track.kind) {
      case "leaves":
        // An easing that overshoots is past the end before its time is up.
        return eased >= 1 ? [] : [track.trace === true ? tracedOut(track.from, eased) : Mark.fade(track.from, 1 - eased)]
      case "enters":
        return [isPartOf(held, track.to.id) ? track.to : track.trace === true ? tracedIn(track.to, eased) : Mark.fade(track.to, eased)]
      case "stays":
        return stays(track, eased, held)
    }
  })
  return { ...motion.to, width: Math.max(motion.from.width, motion.to.width), height: Math.max(motion.from.height, motion.to.height), marks }
})

/** The track's mark's id: the new picture's where it has one. */
const idOf = (track: Track): string => (track.kind === "leaves" ? track.from.id : track.to.id)

/**
 * The plan staged: what goes leaves first, then what stays moves, then what comes arrives, each stage an equal
 * part of the plan's time, and a stage with nothing in it none. A staged plan wants the time of all three.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const staged = (motion: Plan): Plan => {
  const stages = (["leaves", "stays", "enters"] as const).filter((kind) => motion.tracks.some((track) => track.kind === kind && (track.kind !== "stays" || track.isChanged)))
  return {
    ...motion,
    tracks: motion.tracks.map((track) => {
      const at = stages.indexOf(track.kind)
      return at < 0 ? track : { ...track, span: [at / stages.length, (at + 1) / stages.length] as const }
    })
  }
}

/**
 * The plan with the parts named in `order`, as "node:a" names a node and its words, moving one after another,
 * each in an equal part of the plan's time; with `overlap`, from 0 to 1, each starts that share of its part
 * before the one before it ends. A part not named moves for all the plan's time. Data-first or in a pipe.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const staggered: {
  (order: ReadonlyArray<string>, overlap?: number): (motion: Plan) => Plan
  (motion: Plan, order: ReadonlyArray<string>, overlap?: number): Plan
} = /* @__PURE__ */ Function.dual((args) => isPlan(args[0]), (motion: Plan, order: ReadonlyArray<string>, overlap = 0): Plan => {
  const length = order.length === 0 ? 1 : 1 / (1 + (order.length - 1) * (1 - clamp(overlap)))
  const step = length * (1 - clamp(overlap))
  return {
    ...motion,
    tracks: motion.tracks.map((track) => {
      const at = order.findIndex((part) => isPartOf(part, idOf(track)))
      return at < 0 ? track : { ...track, span: [at * step, at * step + length] as const }
    })
  }
})

/**
 * The plan with the lines of the parts named, as "edge:a>b" names a line and its words, drawn on along their length
 * as they come and drawn off as they go, in place of a fade. A part that isn't a path still fades. Data-first or in
 * a pipe.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const traced: {
  (parts: ReadonlyArray<string>): (motion: Plan) => Plan
  (motion: Plan, parts: ReadonlyArray<string>): Plan
} = /* @__PURE__ */ Function.dual(2, (motion: Plan, parts: ReadonlyArray<string>): Plan => ({
  ...motion,
  tracks: motion.tracks.map((track) => (track.kind !== "stays" && parts.some((part) => isPartOf(part, idOf(track))) ? { ...track, trace: true } : track))
}))

/**
 * The plan with no time: a frame of it is the new picture. A reader who asks for less motion is shown a plan this way.
 *
 * @stability stable
 * @category combinators
 * @since 0.1.0
 */
export const instant = (motion: Plan): Plan => ({ ...motion, transition: { ...motion.transition, duration: 0 } })
