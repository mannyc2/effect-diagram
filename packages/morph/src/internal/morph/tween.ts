/**
 * Transitions between two scenes: each pair of marks tweens, entering marks fade in (staggered when asked) and
 * leaving ones fade out, and the scene's size moves with them. A transition is a pure function of time.
 *
 * Each pair is read once into a slot of the engine `Morph.blend` draws by (`engine.ts`), the two scenes its states, and
 * drawn at the weights `1 − p` and `p`: geometry and numeric paint as `a·(1 − p) + b·p`, colours in premultiplied
 * OKLab (OKLCH when asked), a palette token's as each palette reads it, light and dark apart, under a token of the mix
 * the frame's palette holds (`mix-…`), transforms in polar form, poses, outlines with every corner kept and their windings
 * matched, a text whose words change as both texts in the box the two mix to. So where both can draw a change, a
 * transition's frame and `Morph.between` at its share draw a pair alike.
 *
 * What a transition adds: the later mark is drawn throughout; a token the two scenes define apart reads as the
 * earlier's (`~from`) at its start; a change no blend makes (a dash, a head, an effect, a gradient, a clip, another
 * picture) cross-fades two copies (`~from` at `1 − p`, target at `p`); from `duration` on, the scene is `to` itself
 * (s4). A text's colour can be held legible against what it stands on, each of two copies' its own.
 *
 * Everything a frame needs but its time is made once, as the transition is built: the slots, the marks in order with
 * how each comes in, the texts the guard holds. A frame only weighs them.
 *
 * Given a sink, a transition tells how it was built, once, as it is built (never per frame): under `MATCH`, one
 * `MatchStat` of `morph` for each match that paired marks (`by-split`, `by-function`, `by-id`, `by-part`, `by-key`,
 * `by-row`, `by-nearness`) and for the marks left to enter and to leave (`unpaired-enter`, `unpaired-exit`); under
 * `WIDE`, one wide event, `morph/build`, with those counts and its shapes' outlines (matched, cross-faded, their
 * contours, those grown from a point or brought to a new count of points, and the points).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import { lerp } from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import type { Match } from "./blend.ts"
import { clamp01 } from "./curve.ts"
import {
  aligned,
  crossedAt,
  drawsApart,
  type Frame,
  frameOf,
  guardedAt,
  heldAt,
  markAt,
  placedAt,
  type Reading,
  sameList,
  type Slot,
  slotOf
} from "./engine.ts"
import {
  defined,
  type Geometry,
  geometryOf,
  isEllipse,
  isIcon,
  isImage,
  isPath,
  isRect,
  isShape,
  isText,
  sameCounts,
  type Shape,
  tidy
} from "./marks.ts"
import { apart, blendApart, ID, type TransformOptions } from "./matrix.ts"
import { BLACK, type Contrast, floorsOf, guard, type Guarded, inkOf, paintsOf, type Space } from "./paint.ts"
import { type Kind, pair, type PairTally } from "./pair.ts"
import { poseAt, posedOf } from "./pose.ts"
import type { Held } from "./text.ts"

type Mark = Scene.Mark

/** A transition's length (ms) when its options give none. */
export const DURATION = 200
/** The cross-fade (ms) a reduced motion cuts with when its options give none. */
export const FADE = 150
const PAINT_DISCRETE = ["head", "tail", "blend", "cap"] as const

/** A transition's options, read once: its length, curve and stagger in ms, and how marks pair and blend. */
export interface Plan extends TransformOptions {
  readonly durationMs: number
  readonly ease: (p: number) => number
  readonly staggerMs: number
  readonly match?: Match | ReadonlyArray<Match> | ((mark: Mark) => string | undefined) | undefined
  readonly splits?: ReadonlyArray<{ readonly whole: string; readonly pieces: ReadonlyArray<string> }> | undefined
  readonly space?: Space | undefined
  readonly resample?: number | undefined
  readonly contrast?: Contrast | undefined
}

/**
 * What a transition's shape pairs did, counted as it is built: outlines matched point by point, outlines cross-faded
 * as no match was found, the contours matched, those one shape lacks (grown from a point), those brought to a count
 * of points other than their own (cut, closed or retraced), and the points each matched outline moves.
 */
interface OutlineTally {
  outlinesAligned: number
  outlinesFaded: number
  contours: number
  contoursGrown: number
  contoursResampled: number
  points: number
}

/** A moment of a transition: the frame its marks are weighed by, and the texts the contrast guard is to hold in it. */
interface Moment {
  /** How far the curve has gone, past either end too; `share` held to 0 to 1. */
  readonly p: number
  readonly share: number
  readonly frame: Frame
  readonly texts: Map<string, Guarded>
}

/** What one pair draws at a moment, in order. */
type Tween = (now: Moment, out: Array<Mark>) => void

/**
 * What every tween of one transition shares: how its two scenes are read, the transition's options, the least contrast
 * a text may fall to when one is asked, and, when a sink asks, the outlines' tally.
 */
interface Ctx {
  readonly reading: Reading
  readonly plan: Plan
  readonly min: number | undefined
  readonly outlines: OutlineTally | undefined
}

/** A shape pair's outlines, `paths` as they were matched (none when they could not be), counted. */
const tallied = (tally: OutlineTally, a: Shape, b: Shape, paths: ReadonlyArray<Scene.Path> | undefined): void => {
  const [from, to] = paths ?? []
  if (from === undefined || to === undefined) {
    tally.outlinesFaded++
    return
  }
  const oa = Scene.outline(a).contours
  const ob = Scene.outline(b).contours
  tally.outlinesAligned++
  tally.contours += from.outline.contours.length
  tally.contoursGrown += Math.abs(oa.length - ob.length)
  Array.forEach(from.outline.contours, (c, k) => {
    tally.points += c.points.length / 2
    const own = c.points.length === oa[k]?.points.length &&
      to.outline.contours[k]?.points.length === ob[k]?.points.length
    if (!own) tally.contoursResampled++
  })
}

/** Whether two marks name the same effects, in order. */
const sameEffect = (a: Scene.Paint["effect"], b: Scene.Paint["effect"]) =>
  a === b || (a !== undefined && b !== undefined && sameList(Array.ensure(a), Array.ensure(b)))
/** Whether two marks draw alike in what no blend mixes: their heads, blend, cap, dashes and effects, and their clip. */
const sameDiscrete = (a: Mark, b: Mark): boolean => {
  const x = a.paint ?? {}
  const y = b.paint ?? {}
  return Array.every(PAINT_DISCRETE, (k) => x[k] === y[k]) && sameList(x.dash, y.dash) &&
    sameEffect(x.effect, y.effect) && sameClip(a, b)
}
/** Whether two marks are cut to the same shape. */
const sameClip = (a: Mark, b: Mark) =>
  a.clip === b.clip || (a.clip !== undefined && b.clip !== undefined && Patch.same(a.clip, b.clip))
/** A mark at `f` of its opacity; `f` is held to 0 to 1, so a curve past its end never shows a mark more than drawn. */
export const faded = (m: Mark, f: number): Mark => ({
  ...m,
  paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * clamp01(f) }
})

/** Tells the guard, at a moment, of a text drawn by its slot at `weights`, `presence` of it there. */
type Hold = (now: Moment, weights: ReadonlyArray<number>, presence: number) => void

/** How the guard is told of the text a slot draws under `id`; nothing for another mark, or when no text is guarded. */
const holding = (slot: Slot | undefined, id: string, { min, reading }: Ctx): Hold | undefined => {
  if (min === undefined || slot === undefined || !isText(slot.main)) return undefined
  const floor = floorsOf(min, slot.ends)
  return (now, weights, presence) => {
    const guarded = guardedAt(slot, weights, floor, reading.paints)
    if (guarded !== undefined) now.texts.set(id, { ...guarded, presence })
  }
}

/** A slot of one mark, of the earlier scene (0) or the later (1), for the guard to read: none when nothing guards. */
const alone = (m: Mark, state: 0 | 1, { min, reading }: Ctx): Slot | undefined =>
  min === undefined || !isText(m) ? undefined : slotOf([[m, 0, state]], reading)

/** The one state a slot of one mark weighs. */
const WHOLE = [1]

/** The names a pair draws under: its one mark's (the later copy's too), and its earlier copy's. */
interface Names {
  readonly id: string
  readonly from: string
}

/**
 * A pair drawn as two copies: the earlier's look fading out under `from`, the later's fading in under `id`, each as
 * given at a moment. Each copy's text is guarded on its own, its colour read whole while it fades.
 */
const copies = (
  a: Mark,
  b: Mark,
  earlier: (now: Moment) => Mark,
  later: (now: Moment) => Mark,
  names: Names,
  ctx: Ctx
): Tween => {
  const holdFrom = holding(alone(a, 0, ctx), names.from, ctx)
  const holdTo = holding(alone(b, 1, ctx), names.id, ctx)
  return (now, out) => {
    out.push(
      { ...faded(earlier(now), 1 - now.p), id: names.from },
      { ...faded(later(now), now.p), id: names.id }
    )
    holdFrom?.(now, WHOLE, 1 - now.share)
    holdTo?.(now, WHOLE, now.share)
  }
}

/**
 * A pair whose texts' words or face differ: both, laid in the box they mix to, in the paint they mix to where one
 * blends them, else each in its own.
 */
const crossed = (a: Mark, b: Mark, slot: Slot, blends: boolean, names: Names, ctx: Ctx): Tween => {
  const at = (now: Moment, k: 0 | 1, m: Mark): Mark => crossedAt(slot, now.frame.ws, now.frame)[k]?.mark ?? m
  if (!blends) {
    const own = (k: 0 | 1, m: Mark) => {
      const { paint } = tidy(m)
      return (now: Moment): Mark => ({ ...at(now, k, m), paint })
    }
    return copies(a, b, own(0, a), own(1, b), names, ctx)
  }
  const holdFrom = holding(slot, names.from, ctx)
  const holdTo = holding(slot, names.id, ctx)
  return (now, out) => {
    const { ws } = now.frame
    const [first, second] = crossedAt(slot, ws, now.frame)
    if (first !== undefined) out.push({ ...first.mark, id: names.from })
    if (second !== undefined) out.push({ ...second.mark, id: names.id })
    holdFrom?.(now, ws, 1 - now.share)
    holdTo?.(now, ws, now.share)
  }
}

/** Two shapes as paths of one outline (`aligned`), counted; none when they cannot be. Alike ones keep the later's. */
const outlined = (a: Shape, b: Shape, { outlines, plan }: Ctx): ReadonlyArray<Mark> | undefined => {
  const paths = aligned([a, b], plan.anchor ?? 0, plan.resample)
  if (outlines !== undefined) tallied(outlines, a, b, paths)
  const [from, to] = paths ?? []
  if (from === undefined || to === undefined) return undefined
  const same = isPath(b) &&
    Array.every(from.outline.contours, (c, k) => sameList(c.points, to.outline.contours[k]?.points))
  return same ? [{ ...b, paint: a.paint, transform: a.transform, pose: a.pose }, b] : paths
}

/** Whether two marks are drawn by different pictures or glyphs, which cross-fade in the box the two mix to. */
const showsOther = (a: Mark, b: Mark): boolean =>
  isIcon(a) ? isIcon(b) && a.name !== b.name : isImage(a) && isImage(b) && !samePicture(a, b)

/** One pair's tween, its marks read once: drawn as one mark where a blend makes the change, else as two copies. */
const tweenOf = (a: Mark, b: Mark, names: Names, ctx: Ctx): Tween => {
  const present: ReadonlyArray<Held> = [[a, 0, 0], [b, 0, 1]]
  const direct = !isShape(a) || !isShape(b) || (Predicate.isTagged(b, a._tag) && !isPath(a))
  const shapes = direct ? [a, b] : outlined(a, b, ctx)
  const slot = slotOf(present, ctx.reading, shapes ?? [a, b])
  // No outline both can be, or a slot of nothing: each fades where it stands.
  const turned = (geometry: Geometry) => (now: Moment): Mark => {
    const g = geometry.at(now.frame.ws)
    const held = slot === undefined ? undefined : heldAt(slot, now.frame.ws, now.frame.options)
    return held === undefined ? g : { ...g, ...held }
  }
  const still = (m: Mark) => turned(geometryOf(tidy(m), [tidy(m)]))
  if (slot === undefined || shapes === undefined) return copies(a, b, still(a), still(b), names, ctx)
  const both = Array.map([a, b], tidy)
  if (showsOther(a, b)) {
    return copies(a, b, turned(geometryOf(tidy(a), both)), turned(geometryOf(tidy(b), both)), names, ctx)
  }
  const blends = sameDiscrete(a, b) && !drawsApart(slot)
  if (slot.kinds.length > 0) return crossed(a, b, slot, blends, names, ctx)
  if (!blends) return copies(a, b, repainted(slot, a, b), (now) => placedAt(slot, now.frame.ws, now.frame), names, ctx)
  const hold = holding(slot, names.id, ctx)
  const renamed = names.id !== b.id
  return (now, out) => {
    const m = markAt(slot, now.frame.ws, now.frame)
    out.push(renamed ? { ...m, id: names.id } : m)
    hold?.(now, now.frame.ws, 1)
  }
}

/**
 * The later mark where the pair stands at a moment, in the earlier's own paint and cut to its clip (none when it is
 * cut by none: the key left out, never written undefined).
 */
const repainted = (slot: Slot, a: Mark, b: Mark) => {
  const { clip, paint } = tidy(a)
  const cut = !sameClip(a, b)
  return (now: Moment): Mark => {
    const { clip: own, ...rest } = placedAt(slot, now.frame.ws, now.frame)
    const kept = cut ? clip : own
    return { ...rest, ...(kept !== undefined && { clip: kept }), paint: { ...paint } }
  }
}

/** Whether two images show one picture the same way: the same address and fit. */
const samePicture = (a: Scene.Image, b: Scene.Image) => a.href === b.href && (a.fit ?? "cover") === (b.fit ?? "cover")

/** Whether two images show one picture alike in their box: the same picture, corners and focus. */
const sameView = (a: Scene.Image, b: Scene.Image) =>
  samePicture(a, b) && (a.radius ?? 0) === (b.radius ?? 0) && sameList(a.focus, b.focus)

/** Whether two marks of one kind draw alike within their box: corners, points, words, glyph or picture. */
const alike = (a: Mark, b: Mark): boolean => {
  if (isRect(a)) return isRect(b) && (a.radius ?? 0) === (b.radius ?? 0)
  if (isEllipse(a)) return true
  if (isPath(a)) {
    return isPath(b) && a.outline.fillRule === b.outline.fillRule && sameCounts(a.outline, b.outline) &&
      Array.every(a.outline.contours, (c, k) => {
        const d = b.outline.contours[k]
        return d !== undefined && c.closed === d.closed && sameList(c.points, d.points)
      })
  }
  if (isText(a)) return isText(b) && sameList(a.lines, b.lines) && a.anchor === b.anchor
  if (isIcon(a)) return isIcon(b) && a.name === b.name && a.size === b.size
  return isImage(b) && sameView(a satisfies Scene.Image, b)
}

/** Whether two marks are posed alike: a mark turned all the way round stands in its own box, but turns to get there. */
const samePose = (a: Mark, b: Mark): boolean =>
  a.pose === b.pose || (a.pose !== undefined && b.pose !== undefined && Patch.same(a.pose, b.pose))

/** The numbers that place a mark, its transform's and its box's, hashed: the same for equal ones, none with a NaN. */
const placeOf = (transform: Scene.Matrix | undefined, b: Scene.Box): number | undefined => {
  let h = transform === undefined ? 1 : 2
  for (const n of [...(transform ?? []), b.x, b.y, b.width, b.height]) {
    if (globalThis.Number.isNaN(n)) return undefined
    h = Math.imul(h ^ Math.round(n * 1024), 16777619)
  }
  return h
}

/** Whether two marks' boxes are the same. */
const sameBounds = (a: Mark, b: Mark): boolean => {
  const p = Scene.bounds([a])
  const q = Scene.bounds([b])
  return p.x === q.x && p.y === q.y && p.width === q.width && p.height === q.height
}

/**
 * Where a mark stands, the reduced form's pairing: its kind, transform and box hashed as a key (none with a NaN),
 * and whether two marks of one key do stand alike (their numbers equal, not only their hash) and draw alike there. A
 * mark that stands where another did and draws alike stays put.
 */
const standing: Kind = {
  of: (m) => {
    const place = placeOf(m.transform, Scene.bounds([m]))
    return place === undefined ? undefined : `${m._tag}|${place}`
  },
  alike: (a, b) =>
    a === b ||
    (sameList(a.transform, b.transform) && samePose(a, b) && alike(a, b) && sameBounds(a, b))
}

// Transitions -------------------------------------------------------------------------------------------------------

/** One family of both scenes' defs: the later's, and each of the earlier's that differs from it as `name~from`. */
const mergeDefs = <D>(
  from: Readonly<Record<string, D>> | undefined,
  to: Readonly<Record<string, D>> | undefined,
  clash: Set<string>
): Readonly<Record<string, D>> | undefined => {
  if (from === undefined || to === undefined) return to ?? from
  const out: Record<string, D> = { ...from, ...to }
  for (const [k, d] of Record.toEntries(from)) {
    if (Record.has(to, k) && !Patch.same(to[k], d)) {
      clash.add(k)
      out[`${k}~from`] = d
    }
  }
  return out
}

/**
 * Both scenes' palettes and defs as one, the later's over the earlier's: a token or a def the two define apart
 * stays the earlier's as `name~from`, and the earlier scene's marks name it so.
 */
const mergePalettes = (from: Scene.Scene, to: Scene.Scene) => {
  const palette: Record<string, Scene.Swatch> = { ...from.palette, ...to.palette }
  const clash = new Set<string>()
  const effects = new Set<string>()
  for (const [k, s] of Record.toEntries(from.palette)) {
    const t = Record.get(to.palette, k)
    if (Option.isSome(t) && (s.light !== t.value.light || s.dark !== t.value.dark)) {
      clash.add(k)
      palette[`${k}~from`] = s
    }
  }
  const [fills, effect] = from.defs === undefined && to.defs === undefined
    ? [undefined, undefined]
    : [mergeDefs(from.defs?.fills, to.defs?.fills, clash), mergeDefs(from.defs?.effects, to.defs?.effects, effects)]
  const defs = fills === undefined && effect === undefined
    ? undefined
    : { ...(fills && { fills }), ...(effect && { effects: effect }) }
  // The earlier scene's palette as its marks name it: its own tokens, and each renamed.
  const earlier: Record<string, Scene.Swatch> = { ...from.palette }
  for (const k of clash) {
    const own = from.palette[k]
    if (own !== undefined) earlier[`${k}~from`] = own
  }
  // A text or an icon that names no fill is drawn in its palette's ink: the earlier's own, named, where the later's
  // reads otherwise.
  const inked = (m: Mark): string | undefined => {
    const ink = m.paint?.fill === undefined ? inkOf(m) : undefined
    if (ink === undefined) return undefined
    if (!Record.has(from.palette, ink)) return Record.has(to.palette, ink) ? BLACK : undefined
    return clash.has(ink) ? `${ink}~from` : undefined
  }
  if (clash.size === 0 && effects.size === 0 && !Array.some(from.marks, (m) => inked(m) !== undefined)) {
    return { palette, earlier, defs, fromMarks: from.marks }
  }
  const map = (k: string | undefined) => (k !== undefined && clash.has(k) ? `${k}~from` : k)
  // An effect renamed keeps its form: one name, or a list.
  const rename = (k: string) => (effects.has(k) ? `${k}~from` : k)
  const named = (e: Scene.Paint["effect"]) =>
    e === undefined ? e : typeof e === "string" ? rename(e) : Array.map(e, rename)
  return {
    palette,
    earlier,
    defs,
    // Only the paint a mark gives is renamed: a key it leaves out stays out, never written undefined.
    fromMarks: Array.map(from.marks, (m) => {
      const ink = inked(m)
      if (m.paint === undefined && ink === undefined) return m
      const fill = ink ?? map(m.paint?.fill)
      return {
        ...m,
        paint: {
          ...m.paint,
          ...(fill !== undefined && { fill }),
          ...(m.paint?.stroke !== undefined && { stroke: map(m.paint.stroke) }),
          ...(m.paint?.effect !== undefined && { effect: named(m.paint.effect) })
        }
      }
    })
  }
}

/**
 * Both scenes' groups as one, for the marks that leave: the later's, then each of the earlier's that the later has
 * not, or has otherwise, as `id~from` (a group whose parent is renamed is renamed with it). `rename` gives the name a
 * leaving mark's group goes by; none when the earlier scene has no groups.
 */
const mergeGroups = (from: Scene.Scene, to: Scene.Scene) => {
  const earlier = from.groups ?? []
  if (earlier.length === 0) return undefined
  const mine = new Map(Array.map(earlier, (g) => [g.id, g]))
  const theirs = new Map(Array.map(to.groups ?? [], (g) => [g.id, g]))
  const known = new Map<string, boolean>()
  // Whether the earlier scene's group needs its own name: the later has it otherwise, or its parent is renamed.
  const renamed = (id: string): boolean => {
    const done = known.get(id)
    if (done !== undefined) return done
    known.set(id, false) // A loop is cut where it closes.
    const g = mine.get(id)
    const t = theirs.get(id)
    const out = g !== undefined && t !== undefined &&
      (!Patch.same(g, t) || (g.parent !== undefined && renamed(g.parent)))
    known.set(id, out)
    return out
  }
  const rename = (id: string) => (renamed(id) ? `${id}~from` : id)
  const extra = Array.flatMap(earlier, (g) =>
    theirs.has(g.id) && !renamed(g.id) ? [] : [{
      ...defined(g),
      id: rename(g.id),
      ...(g.parent !== undefined && { parent: rename(g.parent) })
    }])
  return { groups: extra.length === 0 ? to.groups : [...(to.groups ?? []), ...extra], rename }
}

/**
 * The groups a transition draws, each that both scenes have moving from the earlier's pose to its own: at a frame's
 * weights; none when no group's pose changes. What else the two have otherwise, a transform, is the later's throughout.
 */
const posedGroups = (from: Scene.Scene, groups: ReadonlyArray<Scene.Group>) => {
  const earlier = new Map(Array.map(from.groups ?? [], (g) => [g.id, g] as const))
  const all = Array.map(groups, (group) => {
    const was = earlier.get(group.id)
    return { group, posed: was === undefined ? undefined : posedOf([was, group], group) }
  })
  if (Array.every(all, ({ posed }) => posed === undefined)) return undefined
  return (weights: ReadonlyArray<number>): ReadonlyArray<Scene.Group> =>
    Array.map(all, ({ group, posed }) => (posed === undefined ? group : { ...group, pose: poseAt(posed, weights) }))
}

/**
 * What a transition's two scenes are as one, whatever its form: their palettes, defs and groups, the earlier's marks
 * as they name them, and the later's ids. The reduced form takes the transition's own.
 */
const merge = (from: Scene.Scene, to: Scene.Scene) => ({
  ...mergePalettes(from, to),
  groups: mergeGroups(from, to),
  ids: new Set(Array.map(to.marks, (m) => m.id))
})

/** Two scenes as one (`merge`). */
export type Merged = ReturnType<typeof merge>

/** A build a sink watches: the sink, when it began by the sink's clock, and the pairing's and outlines' tallies. */
interface Watch {
  readonly sink: Observe.Sink
  readonly start: number
  readonly pairs: PairTally
  readonly outlines: OutlineTally
}

/** A watch over a build, under a sink that takes `MATCH` or `WIDE`; none under any other, which makes nothing. */
const watching = (sink: Observe.Sink | undefined): Watch | undefined => {
  if (sink === undefined || (sink.mask & (Observe.MATCH | Observe.WIDE)) === 0) return undefined
  const now = Observe.clockOf(sink)
  return {
    sink,
    start: now(),
    pairs: { now, rules: [] },
    outlines: {
      outlinesAligned: 0,
      outlinesFaded: 0,
      contours: 0,
      contoursGrown: 0,
      contoursResampled: 0,
      points: 0
    }
  }
}

/**
 * How a build came out, as it tells it: its form, its marks and pairs, and its length; the reduced form's, the
 * transition's, with the cross-fade it cuts with (`fadeMs`).
 */
interface Outcome {
  readonly form: "full" | "reduced"
  readonly from: number
  readonly to: number
  readonly paired: number
  readonly entering: number
  readonly leaving: number
  readonly durationMs: number
  readonly fadeMs?: number
}

/**
 * A build told once it is done: each match's `MatchStat` and the unpaired marks' (`MATCH`; a pair an earlier match
 * made stands, so none is overridden; `missed` is the source marks still unpaired after it), and one `morph/build`
 * wide event (`WIDE`) with its ms by the sink's clock.
 */
const tell = ({ outlines, pairs, sink, start }: Watch, outcome: Outcome): void => {
  if ((sink.mask & Observe.MATCH) !== 0) {
    for (const r of pairs.rules) {
      sink.emit({
        _tag: "MatchStat",
        subsystem: "morph",
        rule: r.rule,
        matched: r.matched,
        missed: r.missed,
        overridden: 0,
        ns: r.ms * 1_000_000
      })
    }
    const unpaired = [["unpaired-enter", outcome.entering], ["unpaired-exit", outcome.leaving]] as const
    for (const [rule, matched] of unpaired) {
      sink.emit({ _tag: "MatchStat", subsystem: "morph", rule, matched, missed: 0, overridden: 0 })
    }
  }
  if ((sink.mask & Observe.WIDE) !== 0) {
    const byRule: Record<string, number> = {}
    for (const r of pairs.rules) byRule[r.rule] = (byRule[r.rule] ?? 0) + r.matched
    sink.emit({
      _tag: "WideEvent",
      unit: "morph/build",
      ms: pairs.now() - start,
      ok: true,
      fields: { ...outcome, ...byRule, ...outlines }
    })
  }
}

/** A transition as this module builds it: its length in ms, the scene at any ms, and its two scenes as one. */
export interface Built {
  readonly durationMs: number
  readonly sample: (ms: number) => Scene.Scene
  readonly merged: Merged
}

/** Each of the later scene's marks' tweens, in its order: none for one that enters, several for one many turn into. */
const tweensOf = (
  pairs: ReadonlyArray<readonly [Mark, Mark, number]>,
  marks: ReadonlyArray<Mark>,
  ctx: Ctx
): ReadonlyArray<ReadonlyArray<Tween>> => {
  const tweens = Array.map(marks, (): Array<Tween> => [])
  for (const [a, b, j] of pairs) {
    const k = tweens[j]?.length ?? 0
    const copy = k === 0 ? "" : `~${k}`
    tweens[j]?.push(tweenOf(a, b, { id: `${b.id}${copy}`, from: `${b.id}~from${copy}` }, ctx))
  }
  return tweens
}

/** A mark only one scene has, drawn at a share of its opacity under its name, its text guarded at its steady state. */
const fading = (m: Mark, drawn: Mark, state: 0 | 1, ctx: Ctx) => {
  const own = tidy(drawn)
  const hold = holding(alone(m, state, ctx), own.id, ctx)
  return (now: Moment, share: number, out: Array<Mark>): void => {
    out.push(faded(own, share))
    hold?.(now, WHOLE, clamp01(share))
  }
}

/**
 * How far in an entering mark is (by its place among the `count` marks of the later scene) at `t`, `p` eased: `p`, or
 * its own share when the marks enter staggered, each a step after the one before it.
 */
const entry = (entering: ReadonlyArray<number>, count: number, plan: Plan) => {
  const { durationMs: duration, ease, staggerMs } = plan
  const n = entering.length
  const stagger = n > 1 && staggerMs * (n - 1) >= duration ? duration / n : staggerMs
  if (stagger === 0) return (_: number, __: number, p: number): number => p
  const span = Math.max(1e-9, duration - stagger * Math.max(0, n - 1))
  const delays = new Float64Array(count)
  Array.forEach(entering, (j, k) => {
    delays[j] = k * stagger
  })
  return (j: number, t: number, _: number): number => ease(clamp01((t - (delays[j] ?? 0)) / span))
}

/**
 * What makes a build a transition's reduced form: which marks may pair (`Kind`), the transition's length (told as the
 * build's `durationMs`, the plan's as its `fadeMs`), and its scenes as the transition has them merged, if it has.
 */
interface Reduced {
  readonly kind: Kind
  readonly lengthMs: number
  readonly merged: Merged | undefined
}

/**
 * A transition, or its `reduced` form. Given a sink that takes `MATCH` or `WIDE`, how it was built is told once it is
 * built, its texts' colours too (`tell`); the frames it samples tell nothing.
 */
export const between = (
  from: Scene.Scene,
  to: Scene.Scene,
  plan: Plan,
  sink?: Observe.Sink,
  reduced?: Reduced
): Built => {
  const watch = watching(sink)
  const duration = plan.durationMs
  const ease = plan.ease
  const merged = reduced?.merged ?? merge(from, to)
  const { defs, earlier, fromMarks, groups, ids, palette } = merged
  // Paint is read as a blend reads it, through the one palette; a token a frame writes (a mix's, the guard's) joins
  // that frame's palette alone.
  const mixes = new Map<string, Scene.Swatch>()
  const paints = paintsOf([{ palette: earlier }, to], palette, mixes)
  const ctx: Ctx = {
    reading: {
      states: [{ marks: fromMarks }, to],
      ranked: [1, 0],
      options: {
        anchor: plan.anchor,
        resample: plan.resample,
        guarded: plan.contrast !== undefined,
        presence: false
      },
      paints,
      colours: new Map()
    },
    plan,
    min: plan.contrast?.min,
    outlines: watch?.outlines
  }
  const { entering, leaving, pairs } = pair(fromMarks, to.marks, plan, reduced?.kind, watch?.pairs)
  // A leaving mark is drawn through the earlier scene's groups, never the later's of the same name.
  const regroup = (m: Mark): Mark =>
    groups === undefined || m.group === undefined || groups.rename(m.group) === m.group
      ? m
      : { ...m, group: groups.rename(m.group) }
  const left = Array.map(
    leaving,
    (m) => fading(m, regroup(ids.has(m.id) ? { ...m, id: `${m.id}~from` } : m), 0, ctx)
  )
  const tweens = tweensOf(pairs, to.marks, ctx)
  const enters = Array.map(to.marks, (m, j) => (tweens[j]?.length ?? 0) > 0 ? undefined : fading(m, m, 1, ctx))
  const inAt = entry(entering, to.marks.length, plan)
  // The camera moves from the one scene's to the other's, as a mark's transform does.
  const camera = from.camera === undefined && to.camera === undefined
    ? undefined
    : apart([from.camera ?? ID, to.camera ?? ID])
  const kept = groups === undefined ? to.groups : groups.groups
  const drawnGroups = kept === undefined ? undefined : Array.map(kept, (g) => defined(g))
  // Less motion slides no group: the later's stand where they do from the first frame, as its marks do.
  const groupsAt = reduced === undefined && drawnGroups !== undefined ? posedGroups(from, drawnGroups) : undefined
  // What every frame shares: the later scene with both scenes' palettes, defs and groups, made once.
  const shared: Scene.Scene = defined({
    ...to,
    palette,
    defs,
    groups: drawnGroups
  })
  // Told once everything a frame shares is made, its texts' colours too: the build's ms is all of it.
  if (watch !== undefined) {
    tell(watch, {
      form: reduced === undefined ? "full" : "reduced",
      from: fromMarks.length,
      to: to.marks.length,
      paired: pairs.length,
      entering: entering.length,
      leaving: leaving.length,
      ...(reduced === undefined ? { durationMs: duration } : { durationMs: reduced.lengthMs, fadeMs: duration })
    })
  }
  const sample = (t: number): Scene.Scene => {
    if (!(t < duration)) return to
    if (t <= 0) return from
    const p = ease(t / duration)
    // A frame's tokens are its own: a frame is the same whichever frames were asked before it.
    mixes.clear()
    const now: Moment = { p, share: clamp01(p), frame: frameOf([1 - p, p], plan, paints), texts: new Map() }
    const marks: Array<Mark> = []
    for (const leave of left) leave(now, 1 - p, marks)
    for (let j = 0; j < tweens.length; j++) {
      for (const tween of tweens[j] ?? []) tween(now, marks)
      enters[j]?.(now, inAt(j, t, p), marks)
    }
    const frame = {
      ...shared,
      // The canvas holds its size between the two: only what is drawn runs past.
      width: lerp(from.width, to.width, now.share),
      height: lerp(from.height, to.height, now.share),
      marks: plan.contrast === undefined ? marks : guard(marks, now.texts, plan.contrast, paints),
      ...(groupsAt !== undefined && { groups: groupsAt(now.frame.ws) }),
      ...(camera !== undefined && { camera: blendApart(camera, now.frame.ws, plan) })
    }
    return mixes.size === 0 ? frame : { ...frame, palette: { ...palette, ...Record.fromEntries(mixes) } }
  }
  return { durationMs: duration, sample, merged }
}

/**
 * A transition's reduced form: marks that stay put stay, everything else cross-fades over `fade` ms (or the whole
 * transition when it is shorter), evenly. Its length is the transition's, and so are its scenes as one (`merged`), when
 * the transition has them. Given `sink`, its build is told as `between`'s is, its length the transition's and its
 * cross-fade's apart.
 */
export const softly = (
  from: Scene.Scene,
  to: Scene.Scene,
  plan: Plan,
  fade: number,
  sink?: Observe.Sink,
  merged?: Merged
): Built => ({
  ...between(
    from,
    to,
    { ...plan, durationMs: Math.min(fade, plan.durationMs), ease: clamp01, staggerMs: 0 },
    sink,
    { kind: standing, lengthMs: plan.durationMs, merged }
  ),
  durationMs: plan.durationMs
})
