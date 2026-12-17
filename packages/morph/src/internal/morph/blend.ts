/**
 * The N-way blend over the union of keyed marks. Every mark of any state is drawn: its opacity is the sum of the
 * weights of the states that have it (times its own opacity there), so a mark one state lacks fades instead of popping
 * at a crossover; its geometry is the weighted mean across the states that have it, directly (never a scale that
 * distorts corners and strokes); shapes of different kinds or counts are brought to one outline first; transforms
 * blend in polar form; written colours blend in premultiplied OKLab. A text whose words or face differ across the
 * states is drawn once for each, laid in the box they mix to, each at its own presence, its copies under names no
 * mark has; blended again, a copy is a text of its own, fading where it was drawn (`text.ts`). A group is drawn once,
 * its transform and opacity mixed across the states that draw it (`groupsOf`). Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { floored, identity, isShape, mixMarks } from "./marks.ts"
import { blendMatrices, ID, type TransformOptions } from "./matrix.ts"
import { alignMany, fitsAsWritten } from "./outline.ts"
import {
  background,
  type Contrast,
  drawnAs,
  floorOf,
  guard,
  type Guarded,
  isLiteral,
  mixColors,
  namer,
  type Paints,
  paintsOf,
  seen,
  type Space,
  tokenMix
} from "./paint.ts"
import { asCopy, asMain, crossfades, type Held, kindsOf, laidIn, mixedBox } from "./text.ts"

type Mark = Scene.Mark

// ── groups ───────────────────────────────────────────────────────────────────────────────────────────

// Each group the states draw is drawn once, as the heaviest of them that draws it draws it, but its transform and
// opacity mixed across the states that draw it by their weights (turns unwrapped about the anchor's, as a mark's own),
// so a mark a group places moves through a blend as one its own transform places does, not all at once where the
// weights cross. A group one state alone draws is that state's: its marks fade with that state's weight, so the group
// does not fade as well.

/** A group as one state draws it, that state's weight, and its index. */
interface Drawn {
  readonly group: Scene.Group
  readonly weight: number
  readonly state: number
}

/** One group across the states that draw it, heaviest first: its transform and opacity mixed by their weights. */
const mixedGroup = (drawn: Array.NonEmptyReadonlyArray<Drawn>, options: TransformOptions): Scene.Group => {
  const first = drawn[0].group
  const sum = Array.reduce(drawn, 0, (s, d) => s + d.weight)
  if (drawn.length < 2 || !(sum > 0)) return first
  const anchor = Option.getOrElse(Array.findFirstIndex(drawn, (d) => d.state === (options.anchor ?? -1)), () => 0)
  return {
    ...first,
    ...(Array.some(drawn, (d) => d.group.transform !== undefined) && {
      transform: blendMatrices(Array.map(drawn, (d) => d.group.transform ?? ID), Array.map(drawn, (d) => d.weight), {
        ...options,
        anchor
      })
    }),
    ...(Array.some(drawn, (d) => d.group.opacity !== undefined) && {
      opacity: Array.reduce(drawn, 0, (s, d) => s + (d.group.opacity ?? 1) * d.weight) / sum
    })
  }
}

/**
 * The groups of the states `live` names (by weight, heaviest first), each once, in the order they first come: mixed
 * across the states that draw it by `weights`.
 */
const groupsOf = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  live: ReadonlyArray<number>,
  options: TransformOptions
): ReadonlyArray<Scene.Group> => {
  const byId = new Map<string, Array.NonEmptyArray<Drawn>>()
  for (const state of live) {
    for (const group of states[state]?.groups ?? []) {
      const drawn = { group, weight: weights[state] ?? 0, state }
      const held = byId.get(group.id)
      if (held === undefined) byId.set(group.id, [drawn])
      else if (Array.every(held, (d) => d.state !== state)) held.push(drawn)
    }
  }
  return Array.map(Array.fromIterable(byId.values()), (held) => mixedGroup(held, options))
}

/** What a mark is matched by across states. */
export type Match = "id" | "part" | "key" | "row" | "near"

/** The options the blend reads. */
export interface BlendOptions extends TransformOptions {
  readonly space?: Space | undefined
  readonly match?: Match | ReadonlyArray<Match> | ((mark: Mark) => string | undefined) | undefined
  readonly resample?: number | undefined
  readonly contrast?: Contrast | undefined
  readonly pinnedPoses?: ReadonlyMap<string, Scene.Pose> | undefined
}

/** A mark's key by one way of matching; none when the mark has nothing to match by that way. */
const keyBy = (kind: Match, m: Mark): string | undefined => {
  if (kind === "id") return `#${m.id}`
  const k = kind === "part" ? m.part : kind === "key" ? m.key : kind === "row" ? m.row : undefined
  return k === undefined ? undefined : `${kind}\u0000${m.role}\u0000${k}`
}

/** A mark's key: the first way of matching that gives one, else its id. */
export const keyOf = (match: BlendOptions["match"]) => (m: Mark): string => {
  if (typeof match === "function") return match(m) ?? `#${m.id}`
  for (const kind of match === undefined ? ["id" as const] : Array.ensure(match)) {
    const k = keyBy(kind, m)
    if (k !== undefined) return k
  }
  return `#${m.id}`
}

/** Each state's marks by key, a key a state holds twice told apart by its count. */
const keyed = (states: ReadonlyArray<Scene.Scene>, key: (m: Mark) => string) =>
  Array.map(states, (s) => {
    const seen = new Map<string, number>()
    const out = new Map<string, Mark>()
    const order: Array<string> = []
    for (const m of s.marks) {
      const k0 = key(m)
      const n = seen.get(k0) ?? 0
      seen.set(k0, n + 1)
      const k = n === 0 ? k0 : `${k0}\u0001${n}`
      out.set(k, m)
      order.push(k)
    }
    return { byKey: out, order }
  })

/** The union's keys in drawing order: the anchor's, each other state's new keys after the key before them there. */
const unionOrder = (
  states: ReadonlyArray<{ readonly order: ReadonlyArray<string> }>,
  ranked: ReadonlyArray<number>
): ReadonlyArray<string> => {
  const placed = new Set<string>()
  const after = new Map<string | undefined, Array<string>>()
  const put = (prev: string | undefined, k: string) => {
    placed.add(k)
    const list = after.get(prev) ?? []
    list.push(k)
    after.set(prev, list)
  }
  for (const i of ranked) {
    let prev: string | undefined
    for (const k of states[i]?.order ?? []) {
      if (!placed.has(k)) put(prev, k)
      prev = k
    }
  }
  const out: Array<string> = []
  const walk = (k: string | undefined) => {
    for (const next of after.get(k) ?? []) {
      out.push(next)
      walk(next)
    }
  }
  walk(undefined)
  return out
}

/** What a mark draws where it draws no paint, as a blend mixes it: clear. */
const CLEAR = "transparent"

/** What a text or an icon is filled with where its palette has no ink for it: black, SVG's own fill. */
const BLACK = "#000000"

/** Whether a paint value draws nothing: none named, or `none`. */
const drawsNone = (v: string | undefined): boolean => v === undefined || v === "none"

/**
 * The ink a mark is filled with where it names no fill, as the writers draw it (`describeMark`): its palette's `text`
 * for a text, `text2` for an icon; none for any other mark, which is filled with nothing there.
 */
const inkOf = (mark: Mark): string | undefined =>
  mark._tag === "Text" ? "text" : mark._tag === "Icon" ? "text2" : undefined

/** An ink as a state draws it: its palette's token, or black where that palette lacks it. */
const inkIn = (ink: string, state: number, paints: Paints): string =>
  paints.swatchIn(state, ink) === undefined ? BLACK : ink

/**
 * A paint some states draw and some draw none of, mixed with clear where none is drawn, each by its weight: the paint
 * fades in and out as premultiplied OKLab mixes `transparent` (spec 02 §3.3), never whole at the heavier side's turn.
 * A state drawing none that weighs nothing is left out, so either end draws that end's paint as it is; none where no
 * state that draws the paint weighs anything.
 */
const fadedPaint = (
  values: ReadonlyArray<string | undefined>,
  weights: ReadonlyArray<number>,
  states: ReadonlyArray<number>,
  paints: Paints
): string | undefined => {
  const weighs = (i: number) => (weights[i] ?? 0) > 0
  const kept = Array.filter(Array.makeBy(values.length, (i) => i), (i) => !drawsNone(values[i]) || weighs(i))
  if (!Array.some(kept, (i) => !drawsNone(values[i]) && weighs(i))) return undefined
  const [first] = kept
  if (kept.length === 1 && first !== undefined) return values[first]
  const read = Array.map(kept, (i) => values[i] === undefined || values[i] === "none" ? CLEAR : values[i] ?? CLEAR)
  const ws = Array.map(kept, (i) => weights[i] ?? 0)
  return Array.every(read, (v) => isLiteral(v, paints.isToken))
    ? Option.getOrUndefined(mixColors(read, ws, "oklab"))
    : tokenMix(read, Array.map(kept, (i) => states[i] ?? -1), ws, paints, "oklab")
}

/**
 * Numbers of each present paint averaged; the anchor's discrete paint; written colours blended, and palette tokens
 * through the palettes of `states`, the state each present paint is in (`tokenMix`); a text's or an icon's fill that
 * some states name and some do not read in those as the ink it is drawn in there, its state's token or else black
 * (`inkOf`); and a paint that some states draw none of faded with clear there (`fadedPaint`).
 */
const paintOf = (
  present: ReadonlyArray<readonly [Mark, number]>,
  states: ReadonlyArray<number>,
  base: Mark,
  paints: Paints,
  space: Space | undefined
): Scene.Paint => {
  const sum = Array.reduce(present, 0, (s, [, w]) => s + w)
  const mean = (get: (p: Scene.Paint) => number | undefined, fb: number) =>
    Array.reduce(present, 0, (s, [m, w]) => s + (get(m.paint ?? {}) ?? fb) * w) / (sum > 0 ? sum : 1)
  const has = (get: (p: Scene.Paint) => number | undefined) =>
    Array.some(present, ([m]) => get(m.paint ?? {}) !== undefined)
  const colour = (get: (p: Scene.Paint) => string | undefined, ink: string | undefined): string | undefined => {
    const own = get(base.paint ?? {})
    const named = Array.map(present, ([m]) => get(m.paint ?? {}))
    const values = ink === undefined || Array.every(named, (v) => v === undefined)
      ? named
      : Array.map(named, (v, j) => v ?? inkIn(ink, states[j] ?? -1, paints))
    const same = Array.every(values, (v) => v === own)
    if (same && (own === undefined || present.length < 2 || !paints.isToken(own))) return own
    const weights = Array.map(present, ([, w]) => Math.max(0, w))
    if (Array.some(values, drawsNone) && !Array.every(values, drawsNone)) {
      return fadedPaint(values, weights, states, paints) ?? own
    }
    if (same || !Array.every(values, (v) => isLiteral(v, paints.isToken))) {
      return tokenMix(values, states, weights, paints, space) ?? own
    }
    return Option.getOrElse(mixColors(Array.map(values, (v) => v ?? ""), weights, space), () => own)
  }
  const fill = colour((p) => p.fill, inkOf(base))
  const stroke = colour((p) => p.stroke, undefined)
  return {
    ...base.paint,
    ...(fill !== undefined && { fill }),
    ...(stroke !== undefined && { stroke }),
    ...(has((p) => p.strokeWidth) && { strokeWidth: Math.max(0, mean((p) => p.strokeWidth, 1)) }),
    ...(has((p) => p.dashOffset) && { dashOffset: mean((p) => p.dashOffset, 0) }),
    // Opacity is presence: the weights of the states that hold the mark (all weights sum to one), times its own.
    opacity: Number.clamp(Array.reduce(present, 0, (s, [m, w]) => s + (m.paint?.opacity ?? 1) * w), {
      minimum: 0,
      maximum: 1
    })
  }
}

/** Shapes of different kinds or counts as paths of one outline; the marks as they are otherwise. */
const shaped = (
  present: ReadonlyArray<readonly [Mark, number]>,
  anchor: number,
  resample: number | undefined
): ReadonlyArray<readonly [Mark, number]> => {
  const marks = Array.map(present, ([m]) => m)
  if (!Array.every(marks, isShape) || marks.length < 2) return present
  const first = marks[0]
  const alike = Array.every(marks, (m) => m._tag === first?._tag) &&
    (first?._tag !== "Path" || Array.every(marks, (m) => m._tag === "Path" && sameShape(m, first))) &&
    inOrder(marks, anchor)
  if (alike) return present
  const outlines = alignMany(Array.map(marks, (m) => Scene.outline(m)), anchor, resample)
  if (outlines === undefined) return present
  return Array.map(present, ([m, w], i): readonly [Mark, number] => [
    isShape(m) ? { ...identity(m), _tag: "Path", outline: outlines[i] ?? Scene.outline(m) } : m,
    w
  ])
}

/**
 * Whether paths of one shape blend point by point as written: each closed contour winds as the anchor's does and fits
 * it best from its own start. A square written from another corner, or the other way round, is fitted first.
 */
const inOrder = (marks: ReadonlyArray<Mark>, anchor: number): boolean => {
  const a = marks[anchor]
  if (a === undefined || a._tag !== "Path") return true
  return Array.every(marks, (m) =>
    m === a || m._tag !== "Path" ||
    Array.every(m.outline.contours, (c, k) => {
      const ca = a.outline.contours[k]
      return ca === undefined || fitsAsWritten(ca, c)
    }))
}

/** Whether two paths have as many contours of as many points. */
const sameShape = (a: Scene.Path, b: Scene.Path): boolean =>
  a.outline.contours.length === b.outline.contours.length &&
  Array.every(a.outline.contours, (c, k) => c.points.length === (b.outline.contours[k]?.points.length ?? -1))

/** Where among the held marks the anchor state's is: the first when it holds none. */
const anchorOf = (present: ReadonlyArray<Held>, options: BlendOptions): number =>
  Option.getOrElse(Array.findFirstIndex(present, ([, , i]) => i === (options.anchor ?? -1)), () => 0)

/** The transform the held marks blend to, turns unwrapped about the anchor's; none when none has one. */
const transformOf = (present: ReadonlyArray<Held>, options: BlendOptions): Scene.Matrix | undefined =>
  Array.some(present, ([m]) => m.transform !== undefined)
    ? blendMatrices(Array.map(present, ([m]) => m.transform ?? ID), Array.map(present, ([, w]) => w), {
      ...options,
      anchor: anchorOf(present, options)
    })
    : undefined

/** The held mark of the heaviest state, the earlier of two alike. */
const heaviestOf = (present: ReadonlyArray<Held>): Held | undefined =>
  Array.reduce(present, present[0], (a, b) => (a === undefined || b[1] > a[1] ? b : a))

/**
 * One union key's mark: geometry, transform and paint blended across the states that hold it; the transform given
 * where it is blended across more than these (a cross-fade's, across all the key's texts).
 */
const blendKey = (
  present: ReadonlyArray<Held>,
  options: BlendOptions,
  paints: Paints,
  transform = transformOf(present, options)
): Mark | undefined => {
  const heaviest = heaviestOf(present)
  if (heaviest === undefined) return undefined
  const weighted = shaped(Array.map(present, ([m, w]) => [m, w] as const), anchorOf(present, options), options.resample)
  const base = weighted[present.indexOf(heaviest)]?.[0] ?? heaviest[0]
  const kinds = Array.filter(weighted, ([m]) => m._tag === base._tag)
  const mixed = floored(mixMarks(base, kinds))
  const pinned = options.pinnedPoses?.get(base.part ?? base.id) ?? options.pinnedPoses?.get(base.id)
  return {
    ...mixed,
    paint: paintOf(weighted, Array.map(present, ([, , i]) => i), base, paints, options.space),
    ...(transform !== undefined && { transform }),
    ...(pinned !== undefined && { pose: pinned })
  }
}

/**
 * How much of a key the blend draws: the weights of the states that hold it (all weights sum to one). Under 1, the key
 * fades in or out, and the guard reads its text at its steady state.
 */
const presenceOf = (held: ReadonlyArray<Held>): number => Array.reduce(held, 0, (s, [, w]) => s + w)

/**
 * A key's texts that cross-fade (`crossfades`): each kind of text (`kindsOf`) blended on its own, laid in the box the
 * key's texts mix to (`laidIn`) under the transform and in the paint they blend to, and drawn at its own presence, so
 * the box and its colour move through the mix as any mark's do while the words cross-fade in it, and either end is
 * that end's text alone. The one drawn most (the earlier of two alike) takes the key's id and what its heaviest text
 * draws (`asMain`); each other is a copy under a name no mark has (`next`), the more drawn named first, so two kinds
 * trade names only where they are drawn alike, in one box and one colour. Each is guarded as the key's texts are,
 * read at its steady state while its kind fades (the kind's presence, given with it).
 */
const crossfaded = (
  present: ReadonlyArray<Held>,
  options: BlendOptions,
  paints: Paints,
  next: (id: string) => string
): ReadonlyArray<readonly [Mark, ReadonlyArray<Held>, number]> => {
  const main = heaviestOf(present)?.[0]
  if (main === undefined) return []
  const box = mixedBox(present)
  const transform = transformOf(present, options)
  const states = Array.map(present, ([, , i]) => i)
  const paint = paintOf(Array.map(present, ([m, w]) => [m, w] as const), states, main, paints, options.space)
  const kinds = Array.flatMap(kindsOf(present), (kind) => {
    const m = blendKey(kind, options, paints, transform)
    return m?._tag === "Text"
      ? [[{ ...laidIn(m, box), paint: { ...paint, opacity: m.paint?.opacity ?? 1 } }, presenceOf(kind)] as const]
      : []
  })
  const drawn = Array.map(kinds, ([m]) => m)
  const most = Order.combine(
    Order.flip(Order.mapInput(Order.Number, (j: number) => drawn[j]?.paint?.opacity ?? 1)),
    Order.Number
  )
  const names = new Map<number, string>()
  for (const [r, j] of Array.sort(Array.makeBy(drawn.length, (j) => j), most).entries()) {
    names.set(j, r === 0 ? main.id : next(main.id))
  }
  return Array.map(drawn, (t, j) => {
    const name = names.get(j) ?? main.id
    return [name === main.id ? asMain(t, name, main) : asCopy(t, name), present, kinds[j]?.[1] ?? 1] as const
  })
}

/**
 * The names copies take in one blend: `id~1`, `id~2` and on, each the first that no mark of any state has and no
 * copy has taken before it, so a blend from a blend that draws copies names its own past theirs.
 */
const namesFor = (states: ReadonlyArray<Scene.Scene>): (id: string) => string => {
  let next: ((id: string) => string) | undefined
  return (id) => (next ??= namer(new Set(Array.flatMap(states, (s) => Array.map(s.marks, (m) => m.id)))))(id)
}

/** The states by weight, heaviest first, the earlier first of two alike. */
const rankedBy = (weights: ReadonlyArray<number>, n: number): ReadonlyArray<number> =>
  Array.sort(
    Array.makeBy(n, (i) => i),
    Order.combine(Order.flip(Order.mapInput(Order.Number, (i: number) => weights[i] ?? 0)), Order.Number)
  )

/** Weights scaled to sum to one; none when they sum to nothing or are not finite. */
const normalized = (weights: ReadonlyArray<number>, n: number): ReadonlyArray<number> | undefined => {
  const ws = Array.map(Array.makeBy(n, (i) => weights[i] ?? 0), (w) => (globalThis.Number.isFinite(w) ? w : 0))
  const sum = Number.sumAll(ws)
  return sum > 0 ? Array.map(ws, (w) => w / sum) : undefined
}

/**
 * A text's guard: the colours it blends from (a token as its state's palette reads it), by weight, and its floor in each
 * palette, from each state's own contrast, at its opacity, against the fill under it there: its colour as that
 * state's palette reads it, a token's light and dark, and where it names no fill the ink it is drawn in. None when none
 * of its fills reads as a colour.
 */
const guardedOf = (
  present: ReadonlyArray<Held>,
  states: ReadonlyArray<Scene.Scene>,
  min: number,
  paints: Paints
): Guarded | undefined => {
  const read = Array.flatMap(present, ([p, w, i]) => {
    const fill = p.paint?.fill
    return fill === undefined || paints.swatchIn(i, fill) === undefined ? [] : [[drawnAs(paints, i, fill), w] as const]
  })
  if (read.length === 0) return undefined
  const ends = Array.flatMap(present, ([p, , i]) => {
    const marks = states[i]?.marks ?? []
    const under = background(marks, marks.indexOf(p), paints.isToken)
    const bg = under === undefined ? undefined : paints.swatchIn(i, under)
    const ink = inkOf(p)
    const fill = p.paint?.fill ?? (ink === undefined ? undefined : inkIn(ink, i, paints))
    const s = fill === undefined ? undefined : paints.swatchIn(i, fill)
    const op = p.paint?.opacity ?? 1
    return bg === undefined || s === undefined ? [] : [
      [
        seen(s.light, bg.light, op),
        seen(s.dark ?? s.light, bg.dark ?? bg.light, op)
      ] as const
    ]
  })
  return {
    colours: read,
    floor: { light: floorOf(min, Array.map(ends, ([l]) => l)), dark: floorOf(min, Array.map(ends, ([, d]) => d)) }
  }
}

/**
 * The blended marks of the states, in the union's drawing order, written into `out`; the paints they read through
 * `paints`, which keeps the swatches of tokens mixed.
 */
export const blendMarks = (
  out: Array<Mark>,
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions,
  paints: Paints
): void => {
  const key = keyOf(options.match)
  const lists = keyed(states, key)
  const ranked = rankedBy(weights, states.length)
  const texts = new Map<string, Guarded>()
  const next = namesFor(states)
  const drawn = new Set<string>()
  // A mark whose id one drawn before it has (two parts whose heavier marks share one) takes a name no mark has.
  const draw = (mark: Mark, held: ReadonlyArray<Held>, presence: number) => {
    const m = drawn.has(mark.id) ? { ...mark, id: next(mark.id) } : mark
    drawn.add(m.id)
    out.push(m)
    if (options.contrast !== undefined && m._tag === "Text") {
      const guarded = guardedOf(held, states, options.contrast.min, paints)
      if (guarded !== undefined) texts.set(m.id, { ...guarded, presence })
    }
  }
  const presentAt = (k: string): Array<Held> => {
    const present: Array<Held> = []
    for (const [i, l] of lists.entries()) {
      const m = l.byKey.get(k)
      if (m !== undefined && (weights[i] ?? 0) !== 0) present.push([m, weights[i] ?? 0, i])
    }
    return present
  }
  for (const k of unionOrder(lists, ranked)) {
    const present = presentAt(k)
    if (crossfades(present)) {
      for (const [m, held, presence] of crossfaded(present, options, paints, next)) draw(m, held, presence)
      continue
    }
    const m = blendKey(present, options, paints)
    if (m !== undefined) draw(m, present, presenceOf(present))
  }
  if (options.contrast !== undefined && texts.size > 0) {
    const kept = guard(out, texts, options.contrast, paints)
    out.length = 0
    out.push(...kept)
  }
}

/** Every state's defs as one, a later's over an earlier's of the same name. */
const mergeDefs = (all: ReadonlyArray<Scene.Scene["defs"]>): Scene.Scene["defs"] => {
  let out: Scene.Scene["defs"]
  for (const d of all) {
    if (d === undefined) continue
    out = {
      ...out,
      ...(d.fills !== undefined && { fills: { ...out?.fills, ...d.fills } }),
      ...(d.effects !== undefined && { effects: { ...out?.effects, ...d.effects } })
    }
  }
  return out
}

/**
 * The scene fields of the blend: the heaviest state's, its size, camera and groups blended, palettes merged, with a
 * swatch for each mix of tokens its marks are painted with.
 */
export const blendScene = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions,
  into: Array<Mark> = []
): Scene.Scene | undefined => {
  const ws = normalized(weights, states.length)
  if (ws === undefined) return states[0]
  const ranked = rankedBy(ws, states.length)
  const top = states[ranked[0] ?? 0]
  if (top === undefined) return undefined
  const live = Array.filter(ranked, (i) => (ws[i] ?? 0) !== 0)
  const mean = (get: (s: Scene.Scene) => number) =>
    Array.reduce(live, 0, (sum, i) => sum + get(states[i] ?? top) * (ws[i] ?? 0))
  const cameras = Array.some(live, (i) => states[i]?.camera !== undefined)
  const palette = Array.reduce([...live].reverse(), {}, (p, i) => ({ ...p, ...states[i]?.palette }))
  const groups = groupsOf(states, ws, live, options)
  const marks = into
  marks.length = 0
  const mixes = new Map<string, Scene.Swatch>()
  blendMarks(marks, states, ws, options, paintsOf(states, palette, mixes))
  const defs = mergeDefs(Array.map([...live].reverse(), (i) => states[i]?.defs))
  return {
    ...top,
    width: mean((s) => s.width),
    height: mean((s) => s.height),
    palette: mixes.size === 0 ? palette : { ...palette, ...Record.fromEntries(mixes) },
    marks,
    ...(defs !== undefined && { defs }),
    ...(groups.length > 0 && { groups }),
    ...(cameras && {
      camera: blendMatrices(
        Array.map(live, (i) => states[i]?.camera ?? ID),
        Array.map(live, (i) => ws[i] ?? 0),
        options
      )
    })
  }
}
