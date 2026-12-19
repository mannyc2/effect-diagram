/**
 * The one engine marks blend by: `Morph.blend` over the states that hold a key (`blend.ts`), and a transition over the
 * two marks of each pair (`tween.ts`). A key's marks are read once into a `Slot`: their geometry as numbers, shapes
 * brought to one outline, transforms and poses taken apart, colours read to OKLab, a text's contrast at each state. A frame is
 * then arithmetic over the slot at the weights given (`markAt`), and only what changes between the marks is worked
 * out: the rest is the base's own.
 *
 * What the two ask of it differs in little. A blend draws the heaviest state's mark and writes each mark's presence
 * (the weights of the states that hold it) as its opacity; a transition draws the later mark, both being there
 * throughout, and draws a change nothing blends (`drawsApart`) as two copies that fade. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Data from "effect/Data"
import { constFalse, constTrue, constUndefined } from "effect/Function"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import { type Geometry, geometryOf, identity, isPath, isShape, isText, sameCounts, tidy } from "./marks.ts"
import { type Apart, apart, blendApart, ID, type TransformOptions } from "./matrix.ts"
import { alignMany, fitsAsWritten } from "./outline.ts"
import {
  background,
  drawnAs,
  type Ends,
  type Guarded,
  inkIn,
  inkOf,
  isLiteral,
  mixColors,
  mixShades,
  mixSwatches,
  type Paints,
  seen,
  type Shades,
  shadesOf,
  type Space,
  type Swatches,
  swatchesOf,
  tokenMix
} from "./paint.ts"
import { poseAt, type Posed, posedOf } from "./pose.ts"
import { boxesOf, crossfades, type Held, kindsOf, laidIn, mixedBox } from "./text.ts"

type Mark = Scene.Mark

/** Lists of as many numbers alike, or both none. */
export const sameList = <A>(a: ReadonlyArray<A> | undefined, b: ReadonlyArray<A> | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && Array.every(a, (v, i) => v === b[i]))

/** Where among `states` the anchor state is: the first when it is none of them. */
export const placeOf = (states: ReadonlyArray<number>, anchor: number | undefined): number =>
  Option.getOrElse(Array.findFirstIndex(states, (i) => i === (anchor ?? -1)), () => 0)

/**
 * The transforms of marks or groups taken apart, one with none standing still; none when they all have one transform
 * (or none), which each draws as its own.
 */
export const apartOf = (
  list: ReadonlyArray<{ readonly transform?: Scene.Matrix | undefined }>
): Apart | undefined =>
  Array.every(list, (o) => sameList(o.transform, list[0]?.transform))
    ? undefined
    : apart(Array.map(list, (o) => o.transform ?? ID))

// ── colours ──────────────────────────────────────────────────────────────────────────────────────────

/** What a mark draws where it draws no paint, as a blend mixes it: clear. */
const CLEAR = "transparent"

/** Whether a paint value draws nothing: none named, or `none`. */
const drawsNone = (v: string | undefined): boolean => v === undefined || v === "none"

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
 * How one colour of a key blends, read once: the base's own at any weights, for every mark reads it alike; one no
 * blend makes (a gradient at an end), the base's own too, the marks apart; one some states draw none of, faded with
 * clear there (`fadedPaint`); palette tokens through the palettes of the states they are in; or written colours.
 */
type Colour =
  | { readonly _tag: "Own"; readonly own: string | undefined }
  | { readonly _tag: "Apart"; readonly own: string | undefined }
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

/** A colour's kinds, told apart by tag. */
const { $is: isColour, $match: matchColour } = /*#__PURE__*/ Data.taggedEnum<Colour>()

/** A colour some state draws with no paint, faded by weight. */
const isFaded = /*#__PURE__*/ isColour("Faded")

/** A colour every state names by a palette's token, mixed by swatch. */
const isTokens = /*#__PURE__*/ isColour("Tokens")

/** The options a key's marks are read by; every other is read by the frame. */
export interface Shaping {
  readonly anchor: number | undefined
  readonly resample: number | undefined
  /** Whether the contrast guard will ask for the texts' own contrasts. */
  readonly guarded: boolean
  /** Whether a mark's opacity is written at every frame: its presence, where a state may lack the mark. */
  readonly presence: boolean
}

/** What reading marks needs: their states, heaviest first, how those read paint, the options, and the colours so far. */
export interface Reading {
  readonly states: ReadonlyArray<Pick<Scene.Scene, "marks">>
  readonly ranked: ReadonlyArray<number>
  readonly options: Shaping
  readonly paints: Paints
  readonly colours: Map<string, Colour>
}

/** Whether an ink reads alike in every one of `states`, black in one whose palette lacks it. */
const inkAlike = (ink: string, states: ReadonlyArray<number>, paints: Paints): boolean => {
  const read = Array.map(states, (i) => paints.swatchIn(i, inkIn(ink, i, paints)))
  return Array.every(
    read,
    (s) => s?.light === read[0]?.light && (s?.dark ?? s?.light) === (read[0]?.dark ?? read[0]?.light)
  )
}

/**
 * How `named`, one for each of `states`, blend where the base draws `own`. Marks painted alike in the same states
 * share one `Colour`, so a frame mixes it once.
 */
const colourOf = (
  own: string | undefined,
  named: ReadonlyArray<string | undefined>,
  states: ReadonlyArray<number>,
  ink: string | undefined,
  { colours, paints }: Reading
): Colour => {
  // A text no state names a fill for is its ink's own wherever the states' palettes read that ink alike.
  const values = ink === undefined || (Array.every(named, (v) => v === undefined) && inkAlike(ink, states, paints))
    ? named
    : Array.map(named, (v, j) => v ?? inkIn(ink, states[j] ?? -1, paints))
  // Most colours never change and read alike everywhere: they need no name to be found by again.
  const same = Array.every(values, (v) => v === own)
  if (same && (own === undefined || values.length < 2 || !paints.isToken(own))) return { _tag: "Own", own }
  const key = Array.join(Array.map([own, ...values, ...Array.map(states, String)], (v) => v ?? "\u0001"), "\u0000")
  const known = colours.get(key)
  if (known !== undefined) return known
  const read = (): Colour => {
    if (Array.every(values, drawsNone)) return { _tag: "Own", own }
    if (Array.some(values, drawsNone)) return { _tag: "Faded", own, states, values }
    if (same || !Array.every(values, (v) => isLiteral(v, paints.isToken))) {
      const swatches = swatchesOf(values, states, paints)
      if (swatches !== undefined) return { _tag: "Tokens", own, states, swatches }
      const alike = same ||
        Array.every(values, (v, j) => v !== undefined && paints.swatchIn(states[j] ?? -1, v) !== undefined)
      return { _tag: alike ? "Own" : "Apart", own }
    }
    return { _tag: "Written", own, states, shades: shadesOf(Array.map(values, (v) => v ?? "")) }
  }
  const made = read()
  colours.set(key, made)
  return made
}

/** A colour a frame mixes: every kind but the base's own. */
type Mixed = Exclude<Colour, { readonly _tag: "Own" | "Apart" }>

/** A colour a frame mixes, as it is. */
const itself = (c: Mixed): Mixed => c

/** The colour a frame mixes: none where it is the base's own at any weights. */
const mixing: (c: Colour) => Mixed | undefined = /*#__PURE__*/ matchColour({
  Own: constUndefined,
  Apart: constUndefined,
  Faded: itself,
  Tokens: itself,
  Written: itself
})

/** Whether a colour changes as no blend of the two makes: one end a gradient, or no paint at all. */
const goesApart: (c: Colour) => boolean = /*#__PURE__*/ matchColour({
  Own: constFalse,
  Apart: constTrue,
  Faded: constTrue,
  Tokens: constFalse,
  Written: constFalse
})

/** The options a frame reads. */
interface FrameOptions extends TransformOptions {
  readonly space?: Space | undefined
}

/** One frame: the weights, how it reads and names paint, and each colour it has mixed. */
export interface Frame {
  readonly ws: ReadonlyArray<number>
  readonly options: FrameOptions
  readonly paints: Paints
  readonly mixed: Map<Mixed, string | undefined>
}

/** A frame at weights `ws`, with nothing mixed yet. */
export const frameOf = (ws: ReadonlyArray<number>, options: FrameOptions, paints: Paints): Frame => ({
  ws,
  options,
  paints,
  mixed: new Map()
})

/** A colour at a frame's weights, mixed the first time the frame asks for it. */
const mixedAt = (colour: Mixed, frame: Frame): string | undefined => {
  if (frame.mixed.has(colour)) return frame.mixed.get(colour)
  const { options, paints, ws } = frame
  const weights = Array.map(colour.states, (i) => Math.max(0, ws[i] ?? 0))
  const mixed = isFaded(colour)
    ? fadedPaint(colour.values, weights, colour.states, paints)
    : isTokens(colour)
    ? mixSwatches(colour.swatches, weights, paints, options.space)
    : Option.getOrUndefined(mixShades(colour.shades, weights, options.space))
  const made = mixed ?? colour.own
  frame.mixed.set(colour, made)
  return made
}

// ── paint ────────────────────────────────────────────────────────────────────────────────────────────

/** How a key's paint blends: its colours, and the numbers its marks give (none where they all give one, or none). */
interface PaintSlot {
  readonly base: Scene.Paint | undefined
  readonly fill: Colour
  readonly stroke: Colour
  /** The fill and the stroke a frame mixes (`mixing`), read once for every frame. */
  readonly fillMixed: Mixed | undefined
  readonly strokeMixed: Mixed | undefined
  readonly strokeWidth: ReadonlyArray<number> | undefined
  readonly dashOffset: ReadonlyArray<number> | undefined
  readonly opacity: ReadonlyArray<number>
  /** Whether a frame writes the opacity, and whether it writes nothing at all. */
  readonly fades: boolean
  readonly still: boolean
}

/**
 * Numbers of each present paint averaged; the base's discrete paint; written colours blended, and palette tokens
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
  const numbers = (get: (p: Scene.Paint) => number | undefined, fb: number) => {
    const read = Array.map(marks, (m) => get(m.paint ?? {}))
    return Array.every(read, (v) => v === read[0]) ? undefined : Array.map(read, (v) => v ?? fb)
  }
  const named = (get: (p: Scene.Paint) => string | undefined) => Array.map(marks, (m) => get(m.paint ?? {}))
  const fill = colourOf(base.paint?.fill, named((p) => p.fill), states, inkOf(base), reading)
  const stroke = colourOf(base.paint?.stroke, named((p) => p.stroke), states, undefined, reading)
  const strokeWidth = numbers((p) => p.strokeWidth, 1)
  const dashOffset = numbers((p) => p.dashOffset, 0)
  const fades = reading.options.presence || numbers((p) => p.opacity, 1) !== undefined
  const fillMixed = mixing(fill)
  const strokeMixed = mixing(stroke)
  return {
    base: base.paint,
    fill,
    stroke,
    fillMixed,
    strokeMixed,
    strokeWidth,
    dashOffset,
    opacity: Array.map(marks, (m) => m.paint?.opacity ?? 1),
    fades,
    still: !fades && fillMixed === undefined && strokeMixed === undefined && strokeWidth === undefined &&
      dashOffset === undefined
  }
}

/** Each value by its weight, over the weights' sum. */
const mean = (values: ReadonlyArray<number>, weights: ReadonlyArray<number>): number => {
  let sum = 0
  let total = 0
  for (let j = 0; j < values.length; j++) {
    const w = weights[j] ?? 0
    sum += (values[j] ?? 0) * w
    total += w
  }
  return total > 0 && total !== 1 ? sum / total : sum
}

/**
 * How much of a key shows: the weights of the states that hold it (all weights sum to one), each times the mark's own
 * opacity there. A curve past its end, whose weights run under 0 and over 1, shows no more than that end does.
 */
const shownAt = ({ opacity }: PaintSlot, weights: ReadonlyArray<number>): number => {
  let sum = 0
  let total = 0
  for (let j = 0; j < opacity.length; j++) {
    const w = Math.max(0, weights[j] ?? 0)
    sum += (opacity[j] ?? 1) * w
    total += w
  }
  return Number.clamp(total > 1 ? sum / total : sum, { minimum: 0, maximum: 1 })
}

/** A key's paint at a frame's weights (`weights`, of the states that hold it): the base's own where none changes. */
const paintAt = (slot: PaintSlot, weights: ReadonlyArray<number>, frame: Frame): Scene.Paint | undefined => {
  if (slot.still) return slot.base
  const fill = slot.fillMixed === undefined ? slot.fill.own : mixedAt(slot.fillMixed, frame)
  const stroke = slot.strokeMixed === undefined ? slot.stroke.own : mixedAt(slot.strokeMixed, frame)
  return {
    ...slot.base,
    ...(fill !== undefined && { fill }),
    ...(stroke !== undefined && { stroke }),
    ...(slot.strokeWidth !== undefined && { strokeWidth: Math.max(0, mean(slot.strokeWidth, weights)) }),
    ...(slot.dashOffset !== undefined && { dashOffset: mean(slot.dashOffset, weights) }),
    ...(slot.fades && { opacity: shownAt(slot, weights) })
  }
}

// ── shapes ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether paths of one shape blend point by point as written: each closed contour winds as the anchor's does and fits
 * it best from its own start. A square written from another corner, or the other way round, is fitted first.
 */
const inOrder = (marks: ReadonlyArray<Mark>, anchor: number): boolean => {
  const a = marks[anchor]
  if (a === undefined || !isPath(a)) return true
  return Array.every(marks, (m) =>
    m === a || !isPath(m) ||
    Array.every(m.outline.contours, (c, k) => {
      const ca = a.outline.contours[k]
      return ca === undefined || fitsAsWritten(ca, c)
    }))
}

/** Shapes as paths of one outline, each fitted to the anchor's; none when an outline cannot be. */
export const aligned = (
  marks: ReadonlyArray<Mark>,
  anchor: number,
  resample: number | undefined
): ReadonlyArray<Scene.Path> | undefined => {
  const shapes = Array.filter(marks, isShape)
  const outlines = shapes.length === marks.length ? alignMany(Array.map(shapes, Scene.outline), anchor, resample) : []
  if (outlines === undefined || outlines.length < shapes.length) return undefined
  return Array.map(shapes, (m, i) => ({ ...identity(m), _tag: "Path", outline: outlines[i] ?? Scene.outline(m) }))
}

/** Shapes of different kinds or counts as paths of one outline (`aligned`); the marks as they are otherwise. */
const shaped = (marks: ReadonlyArray<Mark>, anchor: number, resample: number | undefined): ReadonlyArray<Mark> => {
  if (marks.length < 2 || !Array.every(marks, isShape)) return marks
  const first = marks[0]
  const alike = first !== undefined && Array.every(marks, (m) => Predicate.isTagged(m, first._tag)) &&
    (!isPath(first) || Array.every(marks, (m) => isPath(m) && sameCounts(m.outline, first.outline))) &&
    inOrder(marks, anchor)
  return alike ? marks : aligned(marks, anchor, resample) ?? marks
}

// ── slots ────────────────────────────────────────────────────────────────────────────────────────────

/** One key across the states that hold it: what its mark blends from at any weights, read once. */
export interface Slot {
  /** Each state's mark, and the state it is in. */
  readonly marks: ReadonlyArray<Mark>
  readonly states: ReadonlyArray<number>
  /** The heaviest state's mark, and its geometry across the marks it blends with. */
  readonly main: Mark
  readonly geometry: Geometry
  readonly anchor: number
  readonly apart: Apart | undefined
  readonly posed: Posed | undefined
  readonly paint: PaintSlot
  /** A cross-faded key's kinds of text (`kindsOf`) and its texts' boxes; none for any other. */
  readonly kinds: ReadonlyArray<Slot>
  readonly boxes: ReadonlyArray<ReadonlyArray<number>>
  /** A guarded text's own contrast at each state, at its opacity, against the fill under it there. */
  readonly ends: Ends
}

/** The fill a text is drawn in at a state: the one it names, or the ink it is drawn in there. */
const fillIn = (m: Mark, state: number, paints: Paints): string | undefined => {
  const ink = inkOf(m)
  return m.paint?.fill ?? (ink === undefined ? undefined : inkIn(ink, state, paints))
}

/** Each state's own contrast for a text (`Slot.ends`): its colour as that state's palette reads it, light and dark. */
const endsOf = (present: ReadonlyArray<Held>, { paints, states }: Reading): Ends =>
  Array.flatMap(present, ([p, , i]) => {
    const marks = states[i]?.marks ?? []
    const under = background(marks, marks.indexOf(p), paints.isToken)
    const bg = under === undefined ? undefined : paints.swatchIn(i, under)
    const fill = fillIn(p, i, paints)
    const s = fill === undefined ? undefined : paints.swatchIn(i, fill)
    const op = p.paint?.opacity ?? 1
    return bg === undefined || s === undefined
      ? []
      : [[seen(s.light, bg.light, op), seen(s.dark ?? s.light, bg.dark ?? bg.light, op)] as const]
  })

/**
 * The held marks of one key as a slot, drawn as the heaviest state's is (the first of them in the states' rank); none
 * when no state holds it. `shapes` are the marks brought to one outline, when the caller has brought them.
 */
export const slotOf = (
  present: ReadonlyArray<Held>,
  reading: Reading,
  shapes?: ReadonlyArray<Mark>
): Slot | undefined => {
  const { options, ranked } = reading
  const marks = Array.map(present, ([m]) => m)
  const states = Array.map(present, ([, , i]) => i)
  const at = Option.match(Array.findFirst(ranked, (i) => states.includes(i)), {
    onNone: () => -1,
    onSome: (i) => states.indexOf(i)
  })
  const main = marks[at]
  if (main === undefined) return undefined
  const anchor = placeOf(states, options.anchor)
  const drawn = Array.map(shapes ?? shaped(marks, anchor, options.resample), tidy)
  const base = drawn[at] ?? tidy(main)
  const fading = crossfades(present)
  return {
    marks,
    states,
    main,
    geometry: geometryOf(base, drawn),
    anchor,
    apart: apartOf(marks),
    posed: posedOf(drawn, base),
    paint: paintSlot(drawn, states, base, reading),
    kinds: fading ? slotsIn(kindsOf(present), reading) : [],
    boxes: fading ? boxesOf(present) : [],
    ends: options.guarded && isText(main) ? endsOf(present, reading) : []
  }
}

/** The slots of some keys' held marks, in order, without those no state holds. */
export const slotsIn = (keys: ReadonlyArray<ReadonlyArray<Held>>, reading: Reading): ReadonlyArray<Slot> =>
  Array.flatMap(keys, (present) => {
    const slot = slotOf(present, reading)
    return slot === undefined ? [] : [slot]
  })

/**
 * Whether a key's marks change in a paint no blend makes: a colour to or from a gradient or none. (Discrete paint, a
 * dash or a head, is the caller's to compare: a blend draws the heaviest state's.)
 */
export const drawsApart = ({ paint }: Slot): boolean => goesApart(paint.fill) || goesApart(paint.stroke)

// ── frames ───────────────────────────────────────────────────────────────────────────────────────────

/** The weights of the states that hold a key: the frame's own where every state does. */
export const weightsOf = ({ states }: Slot, { ws }: Frame): ReadonlyArray<number> =>
  states.length === ws.length ? ws : Array.map(states, (i) => ws[i] ?? 0)

/**
 * How a key's marks are held at a frame's weights: the transform they blend to, turns unwrapped about the anchor's, and
 * the pose; each left out where they all have one, the base's own, and none where both are.
 */
export const heldAt = (
  { anchor, apart, posed }: Pick<Slot, "anchor" | "apart" | "posed">,
  weights: ReadonlyArray<number>,
  options: TransformOptions
): Pick<Mark, "transform" | "pose"> | undefined =>
  apart === undefined && posed === undefined ? undefined : {
    ...(apart !== undefined && { transform: blendApart(apart, weights, options, anchor) }),
    ...(posed !== undefined && { pose: poseAt(posed, weights) })
  }

/** A key's geometry, transform and pose at a frame's weights, in the base's own paint. */
export const placedAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): Mark => {
  const m = slot.geometry.at(weights)
  const held = heldAt(slot, weights, frame.options)
  return held === undefined ? m : { ...m, ...held }
}

/** A key's mark at a frame's weights: geometry, transform, pose and paint blended across the states that hold it. */
export const markAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): Mark => {
  const m = slot.geometry.at(weights)
  const held = heldAt(slot, weights, frame.options)
  const paint = paintAt(slot.paint, weights, frame)
  if (paint === undefined || paint === m.paint) return held === undefined ? m : { ...m, ...held }
  return held === undefined ? { ...m, paint } : { ...m, paint, ...held }
}

/** One of a cross-faded key's texts at a frame: the text as drawn, and how much of it its states' weights draw. */
interface Crossed {
  readonly mark: Scene.Text
  readonly presence: number
}

/**
 * A key's texts that cross-fade (`crossfades`), in the order each kind first comes: each kind blended on its own, laid
 * in the box the key's texts mix to (`laidIn`) under the transform and the pose and in the paint they blend to, and drawn at its
 * own presence, so the box and its colour move through the mix as any mark's do while the words cross-fade in it, and
 * either end is that end's text alone.
 */
export const crossedAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): ReadonlyArray<Crossed> => {
  const box = mixedBox(slot.boxes, weights)
  const held = heldAt(slot, weights, frame.options)
  const paint = paintAt(slot.paint, weights, frame)
  return Array.flatMap(slot.kinds, (kind) => {
    const own = weightsOf(kind, frame)
    const m = kind.geometry.at(own)
    if (!isText(m)) return []
    const mark: Scene.Text = {
      ...laidIn(m, box),
      paint: { ...paint, opacity: shownAt(kind.paint, own) },
      ...held
    }
    return [{ mark, presence: Number.sumAll(own) }]
  })
}

/**
 * What the contrast guard holds a text to: the colours it blends from (a token as its state's palette reads it, a text
 * that names none in its ink), by weight, and `floor`, from each state's own contrast (`Slot.ends`). None when none
 * of its fills reads as a colour.
 */
export const guardedAt = (
  slot: Slot,
  weights: ReadonlyArray<number>,
  floor: Guarded["floor"],
  paints: Paints
): Guarded | undefined => {
  const colours: Array<readonly [string, number]> = []
  for (const [j, m] of slot.marks.entries()) {
    const state = slot.states[j] ?? -1
    const fill = fillIn(m, state, paints)
    if (fill === undefined || paints.swatchIn(state, fill) === undefined) continue
    colours.push([drawnAs(paints, state, fill), weights[j] ?? 0])
  }
  return colours.length === 0 ? undefined : { colours, floor }
}
