/**
 * Transitions between two scenes: each pair of marks tweens, entering marks fade in (staggered when asked) and
 * leaving ones fade out, and the scene's size moves with them. A transition is a pure function of time.
 *
 * Values move as `a·(1 − t) + b·t`, which lands on `b` exactly; numeric paint changes (`opacity`, `strokeWidth`)
 * lerp directly, and so do colours written out, in premultiplied OKLab (OKLCH when asked); a colour that changes to,
 * from or between palette tokens blends as each palette reads it, light and dark apart, under a token of the mix the
 * frame's palette holds (`mix-…`), a token the two scenes define apart read as the earlier's (`~from`) at its start;
 * a change no blend makes (a dash, a head, an effect, a gradient, a clip) cross-fades two copies (`~from` at
 * `1 − p`, target at `p`); from `duration` on, the scene is `to` itself (s4). Transforms move in polar form;
 * outlines morph with every corner kept and their windings matched; a text's colour can be held legible against what
 * it stands on.
 *
 * Given a sink, a transition tells how it was built, once, as it is built (never per frame): under `MATCH`, one
 * `MatchStat` of `morph` for each match that paired marks (`by-split`, `by-function`, `by-id`, `by-part`, `by-key`,
 * `by-row`, `by-nearness`) and for the marks left to enter and to leave (`unpaired-enter`, `unpaired-exit`); under
 * `WIDE`, one wide event, `morph/build`, with those counts and its shapes' outlines (matched, cross-faded, their
 * contours, those grown from a point or brought to a new count of points, and the points).
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type { Match } from "./blend.ts"
import { clamp01, lerp } from "./curve.ts"
import { floored, identity, isShape, mixMarks, sameCounts, type Shape } from "./marks.ts"
import { ID, mix, type TransformOptions } from "./matrix.ts"
import { type Paired, pairOutlines } from "./outline.ts"
import {
  background,
  type Contrast,
  floorOf,
  guard,
  type Guarded,
  isLiteral,
  mixColors,
  type Paints,
  paintsOf,
  seen,
  type Space
} from "./paint.ts"
import { type Kind, pair, type PairTally } from "./pair.ts"

type Mark = Scene.Mark
type Tween = (p: number, out: Array<Mark>) => void

/** A transition's length (ms) when its options give none. */
export const DURATION = 200
/** The cross-fade (ms) a reduced motion cuts with when its options give none. */
export const FADE = 150
const PAINT_DISCRETE = ["head", "tail", "blend", "cap"] as const
const FONT = ["family", "size", "weight", "style", "lineHeight"] as const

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

/**
 * What every tween of one transition shares: the palettes' tokens, how the transition's one palette reads a paint
 * (and names a mix), how colours, transforms and outlines move, and, when a sink asks, the outlines' tally.
 */
interface Ctx {
  readonly tokens: (k: string) => boolean
  readonly paints: Paints
  readonly plan: Plan
  readonly outlines: OutlineTally | undefined
}

/** A shape pair's outlines, `pairs` as they were matched (none when they could not be), counted. */
const tallied = (
  tally: OutlineTally,
  oa: Scene.Outline,
  ob: Scene.Outline,
  pairs: ReadonlyArray<Paired> | undefined
): void => {
  if (pairs === undefined) {
    tally.outlinesFaded++
    return
  }
  tally.outlinesAligned++
  tally.contours += pairs.length
  tally.contoursGrown += Math.abs(oa.contours.length - ob.contours.length)
  Array.forEach(pairs, (q, k) => {
    tally.points += q.from.length / 2
    const own = q.from.length === oa.contours[k]?.points.length && q.to.length === ob.contours[k]?.points.length
    if (!own) tally.contoursResampled++
  })
}

const sameList = <A>(a: ReadonlyArray<A> | undefined, b: ReadonlyArray<A> | undefined) =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && Array.every(a, (v, i) => v === b[i]))
/** Whether two marks name the same effects, in order. */
const sameEffect = (a: Scene.Paint["effect"], b: Scene.Paint["effect"]) =>
  a === b || (a !== undefined && b !== undefined && sameList(Array.ensure(a), Array.ensure(b)))
/**
 * A colour change as a function of the share: two written colours blended; or, where either names a palette token,
 * their swatches in the transition's palette (the earlier scene's own under `~from` where the two define it apart)
 * blended light and dark apart, under a token of the mix. None when it is no change, or an end reads as no colour (a
 * gradient, `none`): that change cross-fades two copies.
 */
const colourMix = (x: string | undefined, y: string | undefined, ctx: Ctx): ((p: number) => string) | undefined => {
  if (x === undefined || y === undefined || x === y) return undefined
  if (isLiteral(x, ctx.tokens) && isLiteral(y, ctx.tokens)) {
    return (p) => {
      const t = clamp01(p)
      return Option.getOrElse(mixColors([x, y], [1 - t, t], ctx.plan.space), () => (t < 0.5 ? x : y))
    }
  }
  const a = ctx.paints.swatchOf(x)
  const b = ctx.paints.swatchOf(y)
  if (a === undefined || b === undefined) return undefined
  return (p) => {
    const t = clamp01(p)
    const ws = [1 - t, t]
    const light = mixColors([a.light, b.light], ws, ctx.plan.space)
    const dark = mixColors([a.dark ?? a.light, b.dark ?? b.light], ws, ctx.plan.space)
    return Option.isSome(light) && Option.isSome(dark)
      ? ctx.paints.tokenOf({ light: light.value, dark: dark.value })
      : t < 0.5
      ? x
      : y
  }
}
const sameDiscrete = (a: Scene.Paint, b: Scene.Paint, fill: boolean, stroke: boolean) =>
  Array.every(PAINT_DISCRETE, (k) => a[k] === b[k]) && (fill || a.fill === b.fill) &&
  (stroke || a.stroke === b.stroke) && sameList(a.dash, b.dash) && sameEffect(a.effect, b.effect)
/** Whether two marks are cut to the same shape. */
const sameClip = (a: Mark, b: Mark) =>
  a.clip === b.clip || (a.clip !== undefined && b.clip !== undefined && Patch.same(a.clip, b.clip))
const sameFont = (a: Scene.Text["font"], b: Scene.Text["font"]) => Array.every(FONT, (k) => a[k] === b[k])
/** A mark at `f` of its opacity; `f` is held to 0 to 1, so a curve past its end never shows a mark more than drawn. */
export const faded = (m: Mark, f: number): Mark => ({
  ...m,
  paint: { ...m.paint, opacity: (m.paint?.opacity ?? 1) * clamp01(f) }
})
const after = (t: Tween, f: (m: Mark, p: number) => Mark): Tween => (p, out) => {
  const from = out.length
  t(p, out)
  out.push(...Array.map(out.splice(from), (m) => f(m, p)))
}

/** The paint of `b` at `p` of the way from `a`'s: numbers lerped and written colours blended, where they change. */
const blendPaint = (a: Scene.Paint, b: Scene.Paint, ctx: Ctx) => {
  const op = a.opacity !== b.opacity
  const sw = a.strokeWidth !== b.strokeWidth
  const dO = a.dashOffset !== b.dashOffset
  const fill = colourMix(a.fill, b.fill, ctx)
  const stroke = colourMix(a.stroke, b.stroke, ctx)
  const still = !op && !sw && !dO && fill === undefined && stroke === undefined
  return {
    still,
    discrete: sameDiscrete(a, b, fill !== undefined, stroke !== undefined),
    at: (m: Mark, p: number): Mark => ({
      ...m,
      paint: {
        ...m.paint,
        ...(op && { opacity: lerp(a.opacity ?? 1, b.opacity ?? 1, clamp01(p)) }),
        ...(sw && { strokeWidth: Math.max(0, lerp(a.strokeWidth ?? 1, b.strokeWidth ?? 1, p)) }),
        ...(dO && { dashOffset: lerp(a.dashOffset ?? 0, b.dashOffset ?? 0, p) }),
        ...(fill !== undefined && { fill: fill(p) }),
        ...(stroke !== undefined && { stroke: stroke(p) })
      }
    })
  }
}

const painted = (a: Mark, b: Mark, at: (p: number) => Mark, ctx: Ctx): Tween => {
  const ap = a.paint ?? {}
  const bp = b.paint ?? {}
  const paint = blendPaint(ap, bp, ctx)
  if (paint.discrete && sameClip(a, b)) {
    return paint.still ? (p, out) => void out.push(at(p)) : (p, out) => void out.push(paint.at(at(p), p))
  }
  // The earlier mark fades out in its own paint, cut to its own clip when the two are cut apart (none when it is cut
  // by none: the key left out, never written undefined).
  const cut = (m: Mark): Mark => {
    if (a.clip === b.clip) return m
    const { clip: _clip, ...rest } = m
    return a.clip === undefined ? rest : { ...rest, clip: a.clip }
  }
  return (p, out) => {
    const m = at(p)
    out.push(faded(cut({ ...m, id: `${b.id}~from`, paint: ap }), 1 - p), faded(m, p))
  }
}

const crossFade = <M extends Mark>(a: M, b: M, move: (m: M, p: number) => Mark = (m) => m): Tween => (p, out) =>
  void out.push({ ...faded(move(a, p), 1 - p), id: `${b.id}~from` }, faded(move(b, p), p))

/** Two shapes morphed: their outlines matched (corners kept, windings alike), else cross-faded. */
const morph = (a: Shape, b: Shape, ctx: Ctx): Tween => {
  const oa = Scene.outline(a)
  const ob = Scene.outline(b)
  const pairs = pairOutlines(oa, ob, ctx.plan.resample)
  if (ctx.outlines !== undefined) tallied(ctx.outlines, oa, ob, pairs)
  if (pairs === undefined) return crossFade<Mark>(a, b)
  if (b._tag === "Path" && Array.every(pairs, (q) => sameList(q.from, q.to))) return painted(a, b, () => b, ctx)
  const base = identity(b)
  return painted(a, b, (p) => ({
    ...base,
    _tag: "Path",
    outline: {
      contours: Array.map(pairs, (q) => ({
        // pattern-exception: PAT-04 — per point of every morphing outline, every frame (bench: the motion bench's four morphs, a frame 14 to 22% slower through Array.map)
        // oxlint-disable-next-line effecttsgo/prefer-effect-array
        points: q.from.map((v, i) => lerp(v, q.to[i] ?? 0, p)),
        closed: q.closed
      })),
      fillRule: ob.fillRule
    }
  }), ctx)
}

const textTween = (a: Scene.Text, b: Scene.Text, ctx: Ctx): Tween => {
  const ba = Scene.bounds([a])
  const bb = Scene.bounds([b])
  const move = (m: Scene.Text, p: number) => {
    const at = m === a ? ba : bb
    return Scene.move(m, { x: lerp(ba.x, bb.x, p) - at.x, y: lerp(ba.y, bb.y, p) - at.y })
  }
  return sameList(a.lines, b.lines) && a.anchor === b.anchor && sameFont(a.font, b.font)
    ? painted(a, b, (p) => move(b, p), ctx)
    : crossFade(a, b, move)
}

const tweenOf = (a: Mark, b: Mark, ctx: Ctx): Tween => {
  const two = (base: Mark, p: number) => {
    const m = mixMarks(base, [[a, 1 - p], [b, p]])
    return Number.between(p, { minimum: 0, maximum: 1 }) ? m : floored(m)
  }
  const t = (a._tag === "Rect" && b._tag === "Rect") || (a._tag === "Ellipse" && b._tag === "Ellipse")
    ? painted(a, b, (p) => two(b, p), ctx)
    : a._tag === "Text" && b._tag === "Text"
    ? textTween(a, b, ctx)
    : a._tag === "Icon" && b._tag === "Icon"
    ? (a.name === b.name ? painted(a, b, (p) => two(b, p), ctx) : crossFade(a, b, (m, p) => two(m, p)))
    : a._tag === "Image" && b._tag === "Image"
    ? (samePicture(a, b) ? painted(a, b, (p) => two(b, p), ctx) : crossFade(a, b, (m, p) => two(m, p)))
    : isShape(a) && isShape(b)
    ? morph(a, b, ctx)
    : crossFade(a, b)
  return sameList(a.transform, b.transform)
    ? t
    : after(t, (m, p) => ({ ...m, transform: mix(a.transform ?? ID, b.transform ?? ID, p, ctx.plan) }))
}

/** Whether two images show one picture the same way: the same address and fit. */
const samePicture = (a: Scene.Image, b: Scene.Image) => a.href === b.href && (a.fit ?? "cover") === (b.fit ?? "cover")

/** Whether two images show one picture alike in their box: the same picture, corners and focus. */
const sameView = (a: Scene.Image, b: Scene.Image) =>
  samePicture(a, b) && (a.radius ?? 0) === (b.radius ?? 0) && sameList(a.focus, b.focus)

/** Whether two marks of one kind draw alike within their box: corners, points, words, glyph or picture. */
const alike = (a: Mark, b: Mark): boolean => {
  switch (a._tag) {
    case "Rect":
      return b._tag === "Rect" && (a.radius ?? 0) === (b.radius ?? 0)
    case "Ellipse":
      return true
    case "Path":
      return b._tag === "Path" && a.outline.fillRule === b.outline.fillRule && sameCounts(a.outline, b.outline) &&
        Array.every(a.outline.contours, (c, k) => {
          const d = b.outline.contours[k]
          return d !== undefined && c.closed === d.closed && sameList(c.points, d.points)
        })
    case "Text":
      return b._tag === "Text" && sameList(a.lines, b.lines) && a.anchor === b.anchor
    case "Icon":
      return b._tag === "Icon" && a.name === b.name && a.size === b.size
    case "Image":
      return b._tag === "Image" && sameView(a, b)
  }
}

/** A list of numbers as a key holds it: exactly, but none when it holds a NaN, which equals nothing. */
const nums = (list: ReadonlyArray<number> | undefined): string | undefined => {
  if (list === undefined) return "u"
  let out = ""
  for (const n of list) {
    if (globalThis.Number.isNaN(n)) return undefined
    out += `${n},`
  }
  return out
}

/**
 * Where a mark stands, the reduced form's pairing: its kind, transform and box as a key (none with a NaN), and
 * whether two marks there draw alike within it. A mark that stands where another did and draws alike stays put.
 */
const standing: Kind = {
  of: (m) => {
    const b = Scene.bounds([m])
    const transform = nums(m.transform)
    const box = nums([b.x, b.y, b.width, b.height])
    return transform === undefined || box === undefined ? undefined : `${m._tag}|${transform}|${box}`
  },
  alike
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
  if (clash.size === 0 && effects.size === 0) return { palette, defs, fromMarks: from.marks }
  const map = (k: string | undefined) => (k !== undefined && clash.has(k) ? `${k}~from` : k)
  // An effect renamed keeps its form: one name, or a list.
  const rename = (k: string) => (effects.has(k) ? `${k}~from` : k)
  const named = (e: Scene.Paint["effect"]) =>
    e === undefined ? e : typeof e === "string" ? rename(e) : Array.map(e, rename)
  return {
    palette,
    defs,
    // Only the paint a mark gives is renamed: a key it leaves out stays out, never written undefined.
    fromMarks: Array.map(from.marks, (m) =>
      m.paint
        ? {
          ...m,
          paint: {
            ...m.paint,
            ...(m.paint.fill !== undefined && { fill: map(m.paint.fill) }),
            ...(m.paint.stroke !== undefined && { stroke: map(m.paint.stroke) }),
            ...(m.paint.effect !== undefined && { effect: named(m.paint.effect) })
          }
        }
        : m)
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
      ...g,
      id: rename(g.id),
      ...(g.parent !== undefined && { parent: rename(g.parent) })
    }])
  return { groups: extra.length === 0 ? to.groups : [...(to.groups ?? []), ...extra], rename }
}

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

/** A transition as this module builds it: its length in ms and the scene at any ms. */
export interface Built {
  readonly durationMs: number
  readonly sample: (ms: number) => Scene.Scene
}

/**
 * A text's own contrast at one end, in the light palette and the dark: its colour at its opacity against the fill
 * under it there. None when either reads as no colour.
 */
const endOf = (m: Mark, under: string | undefined, paints: Paints): ReadonlyArray<readonly [number, number]> => {
  const s = m.paint?.fill === undefined ? undefined : paints.swatchOf(m.paint.fill)
  const bg = under === undefined ? undefined : paints.swatchOf(under)
  const op = m.paint?.opacity ?? 1
  return s === undefined || bg === undefined
    ? []
    : [[seen(s.light, bg.light, op), seen(s.dark ?? s.light, bg.dark ?? bg.light, op)] as const]
}

/** In each palette, `min`, or the lowest of the ends' own contrasts there when one is under it. */
const floorsOf = (min: number, ends: ReadonlyArray<readonly [number, number]>): Guarded["floor"] => ({
  light: floorOf(min, Array.map(ends, ([l]) => l)),
  dark: floorOf(min, Array.map(ends, ([, d]) => d))
})

/**
 * The texts the contrast guard keeps legible (each drawn as one mark: its fill kept, or its colours mixed, written
 * or a token's), each with its colours at either end and its floor in each palette: `min`, or the lower end's own
 * contrast there, at its opacity, against the fill under it when that is under `min`.
 */
const textColours = (
  pairs: ReadonlyArray<readonly [Mark, Mark, number]>,
  from: ReadonlyArray<Mark>,
  to: ReadonlyArray<Mark>,
  min: number,
  paints: Paints
) =>
  Array.flatMap(pairs, ([a, b, j]) => {
    const x = a.paint?.fill
    const y = b.paint?.fill
    const read = (v: string | undefined) => v === undefined ? undefined : paints.swatchOf(v)
    if (a._tag !== "Text" || b._tag !== "Text" || x === undefined || y === undefined) return []
    // A fill that reads as no colour (a gradient) is drawn as two copies fading, not one the guard can hold.
    if (read(x) === undefined || read(y) === undefined) return []
    const ends = [
      ...endOf(a, background(from, from.indexOf(a), paints.isToken), paints),
      ...endOf(b, background(to, j, paints.isToken), paints)
    ]
    return [[b.id, x, y, floorsOf(min, ends)] as const]
  })

/**
 * The texts that fade in or out (entering `to`, or leaving `from`), each by its key (the id the frame draws it under), its colour,
 * and its floor in each palette from its one end's own contrast. The guard reads each at its steady state, never at
 * the opacity it ramps through: a text nearly transparent can stand at no floor (spec 03 §5).
 */
const fadingTexts = <K>(
  marks: ReadonlyArray<readonly [Mark, K]>,
  scene: ReadonlyArray<Mark>,
  min: number,
  paints: Paints
): ReadonlyArray<readonly [K, string, Guarded["floor"]]> =>
  Array.flatMap(marks, ([m, id]) => {
    const fill = m.paint?.fill
    if (m._tag !== "Text" || fill === undefined || paints.swatchOf(fill) === undefined) return []
    return [[id, fill, floorsOf(min, endOf(m, background(scene, scene.indexOf(m), paints.isToken), paints))] as const]
  })

/**
 * The guard's texts in a frame at `p`, none when no text is guarded: each text on both ends, its colours mixed by
 * `p`; each leaving text, there `1 − p`; and each entering text, there as far as it is in (`inAt`). A text that fades
 * is read at its steady state (`presence`), its opacity left to ramp.
 */
const guardsOf = (all: {
  readonly texts: ReadonlyArray<readonly [string, string, string, Guarded["floor"]]>
  readonly leaving: ReadonlyArray<readonly [string, string, Guarded["floor"]]>
  readonly entering: ReadonlyArray<readonly [readonly [number, string], string, Guarded["floor"]]>
}): ((p: number, inAt: (j: number) => number) => ReadonlyMap<string, Guarded>) | undefined =>
  all.texts.length + all.leaving.length + all.entering.length === 0 ?
    undefined :
    (p, inAt) =>
      new Map<string, Guarded>([
        ...Array.map(
          all.texts,
          ([id, x, y, floor]) => [id, { colours: [[x, 1 - clamp01(p)], [y, clamp01(p)]], floor }] as const
        ),
        ...Array.map(
          all.leaving,
          ([id, c, floor]) => [id, { colours: [[c, 1]], floor, presence: clamp01(1 - p) }] as const
        ),
        ...Array.map(
          all.entering,
          ([[j, id], c, floor]) => [id, { colours: [[c, 1]], floor, presence: clamp01(inAt(j)) }] as const
        )
      ])

/**
 * A transition; with `kind`, a mark pairs only with one of its kind (`Kind`). Given a sink that takes `MATCH` or
 * `WIDE`, how it was built is told once it is built, its texts' colours too (`tell`); the frames it samples tell
 * nothing. `lengthMs`, when given, is the length the transition it is built for has (the reduced form's, which
 * cross-fades over `plan`'s length): told as its `durationMs`, `plan`'s as its `fadeMs`.
 */
export const between = (
  from: Scene.Scene,
  to: Scene.Scene,
  plan: Plan,
  kind?: Kind,
  sink?: Observe.Sink,
  lengthMs?: number
): Built => {
  const watch = watching(sink)
  const duration = plan.durationMs
  const ease = plan.ease
  const { defs, fromMarks, palette } = mergePalettes(from, to)
  // Paint is read as a blend reads it, through the one palette; a token a frame writes (a mix's, the guard's) joins
  // that frame's palette alone.
  const mixes = new Map<string, Scene.Swatch>()
  const paints = paintsOf([from, to], palette, mixes)
  const ctx: Ctx = {
    tokens: (k) => Record.has(from.palette, k) || Record.has(to.palette, k),
    paints,
    plan,
    outlines: watch?.outlines
  }
  const { entering, leaving, pairs } = pair(fromMarks, to.marks, plan, kind, watch?.pairs)
  const ids = new Set(Array.map(to.marks, (m) => m.id))
  // A leaving mark is drawn through the earlier scene's groups, never the later's of the same name.
  const merged = mergeGroups(from, to)
  const regroup = (m: Mark): Mark =>
    merged === undefined || m.group === undefined || merged.rename(m.group) === m.group
      ? m
      : { ...m, group: merged.rename(m.group) }
  const left = Array.map(leaving, (m) => regroup(ids.has(m.id) ? { ...m, id: `${m.id}~from` } : m))
  const tweens = new Map<number, Array<Tween>>()
  for (const [a, b, j] of pairs) {
    const list = tweens.get(j) ?? []
    const k = list.length
    list.push(k === 0 ? tweenOf(a, b, ctx) : after(tweenOf(a, b, ctx), (m) => ({ ...m, id: `${m.id}~${k}` })))
    tweens.set(j, list)
  }
  const rank = new Map(Array.map(entering, (j, k) => [j, k]))
  const rawS = plan.staggerMs
  const n = entering.length
  const stagger = n > 1 && rawS * (n - 1) >= duration ? duration / n : rawS
  const span = Math.max(1e-9, duration - stagger * Math.max(0, n - 1))
  /** How far in an entering mark is at `t` (eased `p`): `p`, or its own share when the marks enter staggered. */
  const inAt = (j: number, t: number, p: number) =>
    stagger === 0 ? p : ease(clamp01((t - (rank.get(j) ?? 0) * stagger) / span))
  const min = plan.contrast?.min
  const guarded = min === undefined ? undefined : guardsOf({
    texts: textColours(pairs, fromMarks, to.marks, min, paints),
    leaving: fadingTexts(Array.zip(leaving, Array.map(left, (m) => m.id)), fromMarks, min, paints),
    entering: fadingTexts(
      Array.flatMap(entering, (j) => {
        const m = to.marks[j]
        return m === undefined ? [] : [[m, [j, m.id] as const] as const]
      }),
      to.marks,
      min,
      paints
    )
  })
  // The camera moves from the one scene's to the other's, as a mark's transform does.
  const camera = from.camera === undefined && to.camera === undefined
    ? undefined
    : (p: number) => mix(from.camera ?? ID, to.camera ?? ID, p, plan)
  // What every frame shares: the later scene with both scenes' palettes, defs and groups, made once.
  const own: Scene.Scene = merged === undefined || merged.groups === to.groups ? to : { ...to, groups: merged.groups }
  const shared: Scene.Scene = defs === undefined ? { ...own, palette } : { ...own, palette, defs }
  // Told once everything a frame shares is made, its texts' colours too: the build's ms is all of it.
  if (watch !== undefined) {
    tell(watch, {
      form: kind === undefined ? "full" : "reduced",
      from: fromMarks.length,
      to: to.marks.length,
      paired: pairs.length,
      entering: entering.length,
      leaving: leaving.length,
      ...(lengthMs === undefined ? { durationMs: duration } : { durationMs: lengthMs, fadeMs: duration })
    })
  }
  const sample = (t: number): Scene.Scene => {
    if (!(t < duration)) return to
    if (t <= 0) return from
    const p = ease(t / duration)
    // A frame's tokens are its own: a frame is the same whichever frames were asked before it.
    mixes.clear()
    const marks = Array.map(left, (m) => faded(m, 1 - p))
    Array.forEach(to.marks, (m, j) => {
      const list = tweens.get(j)
      if (list !== undefined) { for (const tween of list) tween(p, marks) }
      else marks.push(faded(m, inAt(j, t, p)))
    })
    const kept = plan.contrast === undefined || guarded === undefined
      ? marks
      : guard(marks, guarded(p, (j) => inAt(j, t, p)), plan.contrast, paints)
    const frame = {
      ...shared,
      ...(mixes.size > 0 && { palette: { ...palette, ...Record.fromEntries(mixes) } }),
      // The canvas holds its size between the two: only what is drawn runs past.
      width: lerp(from.width, to.width, clamp01(p)),
      height: lerp(from.height, to.height, clamp01(p)),
      marks: kept
    }
    return camera === undefined ? frame : { ...frame, camera: camera(p) }
  }
  return { durationMs: duration, sample }
}

/**
 * A transition's reduced form: marks that stay put stay, everything else cross-fades over `fade` ms (or the whole
 * transition when it is shorter), evenly. Its length is the transition's. Given `sink`, its build is told as
 * `between`'s is, its length the transition's and its cross-fade's apart.
 */
export const softly = (from: Scene.Scene, to: Scene.Scene, plan: Plan, fade: number, sink?: Observe.Sink): Built => ({
  durationMs: plan.durationMs,
  sample: between(
    from,
    to,
    {
      ...plan,
      durationMs: Math.min(fade, plan.durationMs),
      ease: clamp01,
      staggerMs: 0
    },
    standing,
    sink,
    plan.durationMs
  ).sample
})
