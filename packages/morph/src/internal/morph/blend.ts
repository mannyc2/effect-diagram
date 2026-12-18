/**
 * The N-way blend over the union of keyed marks. Every mark of any state is drawn: its opacity is the sum of the
 * weights of the states that have it (times its own opacity there), so a mark one state lacks fades instead of popping
 * at a crossover; its geometry is the weighted mean across the states that have it, directly (never a scale that
 * distorts corners and strokes); shapes of different kinds or counts are brought to one outline first; transforms
 * blend in polar form; written colours blend in premultiplied OKLab. A text whose words or face differ across the
 * states is drawn once for each, laid in the box they mix to, each at its own presence, its copies under names no
 * mark has; blended again, a copy is a text of its own, fading where it was drawn (`text.ts`). A group is drawn once,
 * its transform and opacity mixed across the states that draw it (`groupsOf`).
 *
 * A blend runs every frame over scenes that stay the same, so it is made in two stages. The first reads the scenes
 * into a `BlendPlan`: marks keyed and paired, shapes brought to one outline, transforms taken apart, colours read to
 * OKLab. The second is arithmetic over the plan at the weights given. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { floored, identity, isShape, mixMarks, sameCounts } from "./marks.ts"
import { type Apart, apart, blendApart, ID, type TransformOptions } from "./matrix.ts"
import { alignMany, fitsAsWritten, meanPoints } from "./outline.ts"
import {
  background,
  type Contrast,
  drawnAs,
  floorOf,
  guard,
  type Guarded,
  isLiteral,
  mixColors,
  mixShades,
  mixSwatches,
  namer,
  type Paints,
  paintsOf,
  seen,
  type Shades,
  shadesOf,
  type Space,
  type Swatches,
  swatchesOf,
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

/** One group across the states that draw it, heaviest first: the groups, and their transforms taken apart (if any). */
interface GroupSlot {
  readonly groups: Array.NonEmptyReadonlyArray<Scene.Group>
  readonly states: ReadonlyArray<number>
  readonly anchor: number
  readonly apart: Apart | undefined
  readonly fades: boolean
}

/** The groups of the states `live` names (by weight, heaviest first), each once, in the order they first come. */
const groupSlots = (
  states: ReadonlyArray<Scene.Scene>,
  live: ReadonlyArray<number>,
  anchor: number | undefined
): ReadonlyArray<GroupSlot> => {
  const byId = new Map<string, Array.NonEmptyArray<readonly [Scene.Group, number]>>()
  for (const state of live) {
    for (const group of states[state]?.groups ?? []) {
      const held = byId.get(group.id)
      if (held === undefined) byId.set(group.id, [[group, state]])
      else if (Array.every(held, ([, i]) => i !== state)) held.push([group, state])
    }
  }
  return Array.map(Array.fromIterable(byId.values()), (held) => {
    const groups = Array.map(held, ([g]) => g)
    const drawnIn = Array.map(held, ([, i]) => i)
    return {
      groups,
      states: drawnIn,
      anchor: placeOf(drawnIn, anchor),
      apart: apartOf(groups),
      fades: Array.some(groups, (g) => g.opacity !== undefined)
    }
  })
}

/** A group's transform and opacity mixed across the states that draw it, by their weights. */
const mixedGroup = (slot: GroupSlot, ws: ReadonlyArray<number>, options: TransformOptions): Scene.Group => {
  const first = slot.groups[0]
  const weights = Array.map(slot.states, (i) => ws[i] ?? 0)
  const sum = Number.sumAll(weights)
  if (slot.groups.length < 2 || !(sum > 0)) return first
  return {
    ...first,
    ...(slot.apart !== undefined && {
      transform: blendApart(slot.apart, weights, { ...options, anchor: slot.anchor })
    }),
    ...(slot.fades && {
      opacity: Array.reduce(slot.groups, 0, (s, g, j) => s + (g.opacity ?? 1) * (weights[j] ?? 0)) / sum
    })
  }
}

/** Where among `states` the anchor state is: the first when it is none of them. */
const placeOf = (states: ReadonlyArray<number>, anchor: number | undefined): number =>
  Option.getOrElse(Array.findFirstIndex(states, (i) => i === (anchor ?? -1)), () => 0)

/** The transforms of marks or groups taken apart, one with none standing still; none when none has one. */
const apartOf = (list: ReadonlyArray<{ readonly transform?: Scene.Matrix | undefined }>): Apart | undefined =>
  Array.some(list, (o) => o.transform !== undefined) ? apart(Array.map(list, (o) => o.transform ?? ID)) : undefined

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
 * How one colour of a key blends, read once: the base's own at any weights; one some states draw none of, faded with
 * clear there (`fadedPaint`); palette tokens through the palettes of the states they are in; or written colours.
 */
type Colour =
  | { readonly _tag: "Own"; readonly own: string | undefined }
  | {
    readonly _tag: "Faded"
    readonly own: string | undefined
    readonly states: ReadonlyArray<number>
    readonly values: ReadonlyArray<string | undefined>
  }
  | {
    readonly _tag: "Tokens"
    readonly own: string | undefined
    readonly states: ReadonlyArray<number>
    readonly swatches: Swatches
  }
  | {
    readonly _tag: "Written"
    readonly own: string | undefined
    readonly states: ReadonlyArray<number>
    readonly shades: Shades
  }

/** What reading a lineup's marks needs: how its states read paint, the options that shape it, and its colours so far. */
interface Reading {
  readonly states: ReadonlyArray<Scene.Scene>
  readonly ranked: ReadonlyArray<number>
  readonly options: Shaping
  readonly paints: Paints
  readonly colours: Map<string, Colour>
}

/**
 * How `values`, one for each of `states`, blend where the base draws `own`. Marks painted alike in the same states
 * share one `Colour`, so a frame mixes it once.
 */
const colourOf = (
  own: string | undefined,
  named: ReadonlyArray<string | undefined>,
  states: ReadonlyArray<number>,
  ink: string | undefined,
  { colours, paints }: Reading
): Colour => {
  const values = ink === undefined || Array.every(named, (v) => v === undefined)
    ? named
    : Array.map(named, (v, j) => v ?? inkIn(ink, states[j] ?? -1, paints))
  const key = Array.join(Array.map([own, ...values, ...Array.map(states, String)], (v) => v ?? "\u0001"), "\u0000")
  const known = colours.get(key)
  if (known !== undefined) return known
  const read = (): Colour => {
    const same = Array.every(values, (v) => v === own)
    if (same && (own === undefined || values.length < 2 || !paints.isToken(own))) return { _tag: "Own", own }
    if (Array.some(values, drawsNone) && !Array.every(values, drawsNone)) return { _tag: "Faded", own, states, values }
    if (same || !Array.every(values, (v) => isLiteral(v, paints.isToken))) {
      const swatches = swatchesOf(values, states, paints)
      return swatches === undefined ? { _tag: "Own", own } : { _tag: "Tokens", own, states, swatches }
    }
    return { _tag: "Written", own, states, shades: shadesOf(Array.map(values, (v) => v ?? "")) }
  }
  const made = read()
  colours.set(key, made)
  return made
}

/** One blend's frame: the weights, how it reads and names paint, and each colour it has mixed. */
interface Frame {
  readonly ws: ReadonlyArray<number>
  readonly options: BlendOptions
  readonly paints: Paints
  readonly mixed: Map<Colour, string | undefined>
}

/** A colour at a frame's weights, mixed the first time the frame asks for it. */
const colourAt = (colour: Colour, frame: Frame): string | undefined => {
  if (colour._tag === "Own") return colour.own
  if (frame.mixed.has(colour)) return frame.mixed.get(colour)
  const { options, paints, ws } = frame
  const weights = Array.map(colour.states, (i) => Math.max(0, ws[i] ?? 0))
  const mix = (): string | undefined => {
    switch (colour._tag) {
      case "Faded":
        return fadedPaint(colour.values, weights, colour.states, paints)
      case "Tokens":
        return mixSwatches(colour.swatches, weights, paints, options.space)
      case "Written":
        return Option.getOrUndefined(mixShades(colour.shades, weights, options.space))
    }
  }
  const made = mix() ?? colour.own
  frame.mixed.set(colour, made)
  return made
}

/** How a key's paint blends: its colours, and the numbers each state's mark gives (none where no state gives one). */
interface PaintSlot {
  readonly base: Scene.Paint | undefined
  readonly fill: Colour
  readonly stroke: Colour
  readonly strokeWidth: ReadonlyArray<number> | undefined
  readonly dashOffset: ReadonlyArray<number> | undefined
  readonly opacity: ReadonlyArray<number>
}

/**
 * Numbers of each present paint averaged; the anchor's discrete paint; written colours blended, and palette tokens
 * through the palettes of `states`, the state each present paint is in; a text's or an icon's fill that some states
 * name and some do not read in those as the ink it is drawn in there, its state's token or else black (`inkOf`); and a
 * paint that some states draw none of faded with clear there (`fadedPaint`).
 */
const paintSlot = (
  marks: ReadonlyArray<Mark>,
  states: ReadonlyArray<number>,
  base: Mark,
  reading: Reading
): PaintSlot => {
  const numbers = (get: (p: Scene.Paint) => number | undefined, fb: number) =>
    Array.some(marks, (m) => get(m.paint ?? {}) !== undefined)
      ? Array.map(marks, (m) => get(m.paint ?? {}) ?? fb)
      : undefined
  const named = (get: (p: Scene.Paint) => string | undefined) => Array.map(marks, (m) => get(m.paint ?? {}))
  return {
    base: base.paint,
    fill: colourOf(base.paint?.fill, named((p) => p.fill), states, inkOf(base), reading),
    stroke: colourOf(base.paint?.stroke, named((p) => p.stroke), states, undefined, reading),
    strokeWidth: numbers((p) => p.strokeWidth, 1),
    dashOffset: numbers((p) => p.dashOffset, 0),
    opacity: Array.map(marks, (m) => m.paint?.opacity ?? 1)
  }
}

/** Each value by its weight, summed. */
const summed = (values: ReadonlyArray<number>, weights: ReadonlyArray<number>): number =>
  Array.reduce(values, 0, (s, v, j) => s + v * (weights[j] ?? 0))

/** A key's paint at a frame's weights (`weights`, of the states that hold it). */
const paintAt = (slot: PaintSlot, weights: ReadonlyArray<number>, frame: Frame): Scene.Paint => {
  const sum = Number.sumAll(weights)
  const over = sum > 0 ? sum : 1
  const fill = colourAt(slot.fill, frame)
  const stroke = colourAt(slot.stroke, frame)
  return {
    ...slot.base,
    ...(fill !== undefined && { fill }),
    ...(stroke !== undefined && { stroke }),
    ...(slot.strokeWidth !== undefined && { strokeWidth: Math.max(0, summed(slot.strokeWidth, weights) / over) }),
    ...(slot.dashOffset !== undefined && { dashOffset: summed(slot.dashOffset, weights) / over }),
    // Opacity is presence: the weights of the states that hold the mark (all weights sum to one), times its own.
    opacity: Number.clamp(summed(slot.opacity, weights), { minimum: 0, maximum: 1 })
  }
}

/** Shapes of different kinds or counts as paths of one outline; the marks as they are otherwise. */
const shaped = (marks: ReadonlyArray<Mark>, anchor: number, resample: number | undefined): ReadonlyArray<Mark> => {
  if (!Array.every(marks, isShape) || marks.length < 2) return marks
  const first = marks[0]
  const alike = Array.every(marks, (m) => m._tag === first?._tag) &&
    (first?._tag !== "Path" || Array.every(marks, (m) => m._tag === "Path" && sameCounts(m.outline, first.outline))) &&
    inOrder(marks, anchor)
  if (alike) return marks
  const outlines = alignMany(Array.map(marks, (m) => Scene.outline(m)), anchor, resample)
  if (outlines === undefined) return marks
  return Array.map(
    marks,
    (m, i): Mark => isShape(m) ? { ...identity(m), _tag: "Path", outline: outlines[i] ?? Scene.outline(m) } : m
  )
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

/** A text's contrast at each state that holds it, in the light palette and the dark. */
type Ends = ReadonlyArray<readonly [number, number]>

/** One key across the states that hold it: what its mark blends from at any weights, read once. */
interface Slot {
  /** Each state's mark, and the state it is in. */
  readonly marks: ReadonlyArray<Mark>
  readonly states: ReadonlyArray<number>
  /** The heaviest state's mark, and it as a shape the others blend with. */
  readonly main: Mark
  readonly base: Mark
  /** The marks `base` blends with, brought to its kind and shape, each with its place among `marks`. */
  readonly peers: ReadonlyArray<readonly [Mark, number]>
  readonly anchor: number
  readonly apart: Apart | undefined
  readonly paint: PaintSlot
  /** A cross-faded key's kinds of text (`kindsOf`); none for any other. */
  readonly kinds: ReadonlyArray<Slot>
  readonly ends: Ends
}

/** A state's mark under a key, as `text.ts` reads it. */
const heldAt = (slot: Pick<Slot, "marks" | "states">, weights: ReadonlyArray<number>): ReadonlyArray<Held> =>
  Array.map(slot.marks, (m, j) => [m, weights[j] ?? 0, slot.states[j] ?? -1] as const)

/**
 * Each state's own contrast for a text, at its opacity, against the fill under it there: its colour as that state's
 * palette reads it, a token's light and dark, and where it names no fill the ink it is drawn in.
 */
const endsOf = (present: ReadonlyArray<Held>, { paints, states }: Reading): Ends =>
  Array.flatMap(present, ([p, , i]) => {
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

/** The held marks of one key as a slot; none when no state holds it. */
const slotOf = (present: ReadonlyArray<Held>, reading: Reading): Slot | undefined => {
  const { options, ranked } = reading
  const marks = Array.map(present, ([m]) => m)
  const states = Array.map(present, ([, , i]) => i)
  // The heaviest state that holds it, the earlier of two alike: the first of them in the states' rank.
  const at = Option.match(Array.findFirst(ranked, (i) => states.includes(i)), {
    onNone: () => -1,
    onSome: (i) => states.indexOf(i)
  })
  const main = marks[at]
  if (main === undefined) return undefined
  const anchor = placeOf(states, options.anchor)
  const shapes = shaped(marks, anchor, options.resample)
  const base = shapes[at] ?? main
  return {
    marks,
    states,
    main,
    base,
    peers: Array.flatMap(
      shapes,
      (m, j) =>
        m._tag === base._tag && (m._tag !== "Path" || base._tag !== "Path" || sameCounts(m.outline, base.outline))
          ? [[m, j] as const]
          : []
    ),
    anchor,
    apart: apartOf(marks),
    paint: paintSlot(shapes, states, base, reading),
    kinds: crossfades(present) ? slotsIn(kindsOf(present), reading) : [],
    ends: options.guarded && main._tag === "Text" ? endsOf(present, reading) : []
  }
}

/** The slots of some keys' held marks, in order, without those no state holds. */
const slotsIn = (keys: ReadonlyArray<ReadonlyArray<Held>>, reading: Reading): ReadonlyArray<Slot> =>
  Array.flatMap(keys, (present) => {
    const slot = slotOf(present, reading)
    return slot === undefined ? [] : [slot]
  })

/** The transform a key's marks blend to, turns unwrapped about the anchor's; none when none has one. */
const transformOf = (slot: Slot, weights: ReadonlyArray<number>, options: BlendOptions): Scene.Matrix | undefined =>
  slot.apart === undefined ? undefined : blendApart(slot.apart, weights, { ...options, anchor: slot.anchor })

/** The geometry a key's marks blend to; a path's point by point, for its peers are brought to its own counts. */
const geometryOf = (slot: Slot, weights: ReadonlyArray<number>): Mark => {
  const { base, peers } = slot
  const paths = base._tag === "Path" ? Array.flatMap(peers, ([m]) => (m._tag === "Path" ? [m.outline] : [])) : []
  if (base._tag !== "Path" || !Array.isArrayNonEmpty(paths)) {
    return floored(mixMarks(base, Array.map(peers, ([m, j]) => [m, weights[j] ?? 0] as const)))
  }
  const ws = Array.map(peers, ([, j]) => weights[j] ?? 0)
  return {
    ...base,
    outline: {
      ...base.outline,
      contours: Array.map(base.outline.contours, (c, k) => ({
        ...c,
        points: meanPoints(Array.map(paths, (o) => o.contours[k]?.points ?? c.points), ws)
      }))
    }
  }
}

/**
 * One union key's mark: geometry, transform and paint blended across the states that hold it; the transform given
 * where it is blended across more than these (a cross-fade's, across all the key's texts).
 */
const blendKey = (
  slot: Slot,
  frame: Frame,
  weights = weightsOf(slot, frame),
  transform = transformOf(slot, weights, frame.options)
): Mark => {
  const { base } = slot
  const poses = frame.options.pinnedPoses
  const pinned = poses?.get(base.part ?? base.id) ?? poses?.get(base.id)
  return {
    ...geometryOf(slot, weights),
    paint: paintAt(slot.paint, weights, frame),
    ...(transform !== undefined && { transform }),
    ...(pinned !== undefined && { pose: pinned })
  }
}

/** The weights of the states that hold a key. */
const weightsOf = (slot: Slot, frame: Frame): ReadonlyArray<number> => Array.map(slot.states, (i) => frame.ws[i] ?? 0)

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
  slot: Slot,
  weights: ReadonlyArray<number>,
  frame: Frame,
  next: (id: string) => string
): ReadonlyArray<readonly [Mark, number]> => {
  const { main } = slot
  const box = mixedBox(heldAt(slot, weights))
  const transform = transformOf(slot, weights, frame.options)
  const paint = paintAt(slot.paint, weights, frame)
  const kinds = Array.flatMap(slot.kinds, (kind) => {
    const own = weightsOf(kind, frame)
    const m = blendKey(kind, frame, own, transform)
    return m._tag === "Text"
      ? [[{ ...laidIn(m, box), paint: { ...paint, opacity: m.paint?.opacity ?? 1 } }, Number.sumAll(own)] as const]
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
    return [name === main.id ? asMain(t, name, main) : asCopy(t, name), kinds[j]?.[1] ?? 1] as const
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
 * palette, from each state's own contrast (`endsOf`). None when none of its fills reads as a colour.
 */
const guardedOf = (slot: Slot, weights: ReadonlyArray<number>, min: number, paints: Paints): Guarded | undefined => {
  const read = Array.flatMap(heldAt(slot, weights), ([p, w, i]) => {
    const fill = p.paint?.fill
    return fill === undefined || paints.swatchIn(i, fill) === undefined ? [] : [[drawnAs(paints, i, fill), w] as const]
  })
  if (read.length === 0) return undefined
  return {
    colours: read,
    floor: {
      light: floorOf(min, Array.map(slot.ends, ([l]) => l)),
      dark: floorOf(min, Array.map(slot.ends, ([, d]) => d))
    }
  }
}

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────────

/** The options a plan is read by; every other is read by the frame. */
interface Shaping {
  readonly match: BlendOptions["match"]
  readonly anchor: number | undefined
  readonly resample: number | undefined
  readonly guarded: boolean
}

/** The states as one order of their weights draws them: each key's slot in drawing order, and the scene's own fields. */
interface Lineup {
  readonly live: ReadonlyArray<number>
  readonly palette: Scene.Scene["palette"]
  readonly defs: Scene.Scene["defs"]
  readonly slots: ReadonlyArray<Slot>
  readonly groups: ReadonlyArray<GroupSlot>
  readonly camera: Apart | undefined
}

/** A blend's first stage: some states' marks by key, under some options, and each lineup asked of them so far. */
interface BlendPlan {
  readonly shaping: Shaping
  readonly lists: ReturnType<typeof keyed>
  readonly lineups: Map<string, Lineup>
}

/** A run of states plans are kept for: those of the states so far, and the runs that go on from them. */
interface Run {
  readonly plans: Array<BlendPlan>
  readonly next: WeakMap<Scene.Scene, Run>
}

/**
 * Plans by their states, scene by scene. Each step is weak, so a plan goes with any one of its scenes and keeps none of
 * them: a drag lets go of the renders it has passed.
 */
const runs = /*#__PURE__*/ new WeakMap<Scene.Scene, Run>()

/** Mark arrays a blend has written into (`Morph.blendInto`): what a scene holding one draws may yet change. */
const buffers = /*#__PURE__*/ new WeakSet<ReadonlyArray<Mark>>()

/** How many plans a run of states keeps (one for each way its callers blend them), the oldest going first. */
const PLANS = 4

/** How many lineups a plan keeps: two states have two, and a few more as either end is reached. */
const LINEUPS = 8

const sameMatch = (a: BlendOptions["match"], b: BlendOptions["match"]): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && Array.every(a, (k, i) => k === b[i]))

const sameShaping = (a: Shaping, b: Shaping): boolean =>
  a.anchor === b.anchor && a.resample === b.resample && a.guarded === b.guarded && sameMatch(a.match, b.match)

/** The run a list of states ends at; none when one of them may be drawn over, so nothing read of it can be kept. */
const runOf = (states: ReadonlyArray<Scene.Scene>): Run | undefined => {
  let at = runs
  let run: Run | undefined
  for (const s of states) {
    if (buffers.has(s.marks)) return undefined
    run = at.get(s)
    if (run === undefined) at.set(s, run = { plans: [], next: new WeakMap() })
    at = run.next
  }
  return run
}

/** The plan of a blend of `states`, read the first time these states are blended so. */
const planOf = (states: ReadonlyArray<Scene.Scene>, shaping: Shaping): BlendPlan => {
  const run = runOf(states)
  const known = run === undefined ? Option.none() : Array.findFirst(run.plans, (p) => sameShaping(p.shaping, shaping))
  if (Option.isSome(known)) return known.value
  const plan: BlendPlan = { shaping, lists: keyed(states, keyOf(shaping.match)), lineups: new Map() }
  if (run !== undefined && run.plans.push(plan) > PLANS) run.plans.shift()
  return plan
}

/** Every key's slot, in the union's drawing order: the marks of the live states that hold it. */
const slotsOf = (lists: BlendPlan["lists"], live: ReadonlyArray<number>, reading: Reading): ReadonlyArray<Slot> =>
  slotsIn(
    Array.map(unionOrder(lists, reading.ranked), (k) => {
      const present: Array<Held> = []
      for (const [i, l] of lists.entries()) {
        const m = l.byKey.get(k)
        if (m !== undefined && live.includes(i)) present.push([m, 0, i])
      }
      return present
    }),
    reading
  )

/** The plan's lineup for weights `ws`, which rank the states as `ranked`, read the first time it is asked for. */
const lineupOf = (
  plan: BlendPlan,
  states: ReadonlyArray<Scene.Scene>,
  ws: ReadonlyArray<number>,
  ranked: ReadonlyArray<number>
): Lineup => {
  const live = Array.filter(ranked, (i) => (ws[i] ?? 0) !== 0)
  const key = `${Array.join(Array.map(ranked, String), ",")}|${Array.join(Array.map(live, String), ",")}`
  const known = plan.lineups.get(key)
  if (known !== undefined) return known
  const lightest = Array.reverse(live)
  const palette = Array.reduce(lightest, {}, (p, i) => ({ ...p, ...states[i]?.palette }))
  const options = plan.shaping
  // Reading names no mix, so what it would name them in is never read.
  const reading: Reading = { states, ranked, options, paints: paintsOf(states, palette, new Map()), colours: new Map() }
  const lineup: Lineup = {
    live,
    palette,
    defs: mergeDefs(Array.map(lightest, (i) => states[i]?.defs)),
    slots: slotsOf(plan.lists, live, reading),
    groups: groupSlots(states, live, options.anchor),
    camera: Array.some(live, (i) => states[i]?.camera !== undefined)
      ? apart(Array.map(live, (i) => states[i]?.camera ?? ID))
      : undefined
  }
  if (plan.lineups.size >= LINEUPS) {
    for (const oldest of plan.lineups.keys()) {
      plan.lineups.delete(oldest)
      break
    }
  }
  plan.lineups.set(key, lineup)
  return lineup
}

/** The blended marks of a lineup, in the union's drawing order, written into `out`. */
const blendMarks = (
  out: Array<Mark>,
  slots: ReadonlyArray<Slot>,
  states: ReadonlyArray<Scene.Scene>,
  frame: Frame
): void => {
  const { contrast } = frame.options
  const texts = new Map<string, Guarded>()
  const next = namesFor(states)
  const drawn = new Set<string>()
  // A mark whose id one drawn before it has (two parts whose heavier marks share one) takes a name no mark has.
  const draw = (mark: Mark, slot: Slot, weights: ReadonlyArray<number>, presence: number) => {
    const m = drawn.has(mark.id) ? { ...mark, id: next(mark.id) } : mark
    drawn.add(m.id)
    out.push(m)
    if (contrast !== undefined && m._tag === "Text") {
      const guarded = guardedOf(slot, weights, contrast.min, frame.paints)
      if (guarded !== undefined) texts.set(m.id, { ...guarded, presence })
    }
  }
  for (const slot of slots) {
    const weights = weightsOf(slot, frame)
    // How much of a key is drawn: under 1, it fades, and the guard reads its text at its steady state.
    if (slot.kinds.length === 0) draw(blendKey(slot, frame, weights), slot, weights, Number.sumAll(weights))
    else for (const [m, presence] of crossfaded(slot, weights, frame, next)) draw(m, slot, weights, presence)
  }
  if (contrast !== undefined && texts.size > 0) {
    const kept = guard(out, texts, contrast, frame.paints)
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
 * swatch for each mix of tokens its marks are painted with. Its marks are written into `into`, a buffer its caller
 * writes again, where one is given.
 */
export const blendScene = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions,
  into?: Array<Mark>
): Scene.Scene | undefined => {
  const ws = normalized(weights, states.length)
  if (ws === undefined) return states[0]
  const ranked = rankedBy(ws, states.length)
  const top = states[ranked[0] ?? 0]
  if (top === undefined) return undefined
  const marks = into ?? []
  marks.length = 0
  if (into !== undefined) buffers.add(into)
  const { anchor, contrast, match, resample } = options
  const plan = planOf(states, { match, anchor, resample, guarded: contrast !== undefined })
  const { camera, defs, groups, live, palette, slots } = lineupOf(plan, states, ws, ranked)
  const mean = (get: (s: Scene.Scene) => number) =>
    Array.reduce(live, 0, (sum, i) => sum + get(states[i] ?? top) * (ws[i] ?? 0))
  const mixes = new Map<string, Scene.Swatch>()
  blendMarks(marks, slots, states, { ws, options, paints: paintsOf(states, palette, mixes), mixed: new Map() })
  return {
    ...top,
    width: mean((s) => s.width),
    height: mean((s) => s.height),
    palette: mixes.size === 0 ? palette : { ...palette, ...Record.fromEntries(mixes) },
    marks,
    ...(defs !== undefined && { defs }),
    ...(groups.length > 0 && { groups: Array.map(groups, (g) => mixedGroup(g, ws, options)) }),
    ...(camera !== undefined && { camera: blendApart(camera, Array.map(live, (i) => ws[i] ?? 0), options) })
  }
}
