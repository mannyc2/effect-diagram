/**
 * The one engine marks blend by: `Morph.blend` over the states that hold a key (`blend.ts`), and a transition over the
 * two marks of each pair (`tween.ts`). A key's marks are read once into a `Slot`: their geometry as numbers, shapes
 * brought to one outline, transforms and poses taken apart, colours read to OKLab, a text's contrast at each state. A frame is
 * then arithmetic over the slot at the weights given (`markAt`), and only what changes between the marks is worked
 * out: the rest is the base's own.
 *
 * What the two ask of it differs in little. A blend draws the heaviest state's mark and writes each mark's presence
 * (the weights of the states that hold it) as its opacity; a transition draws the later mark, both being there
 * throughout, and draws a change nothing blends (`PaintSlot.apart`) as two copies that fade. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import { type Holding, holdingOf, type TransformOptions } from "./held.ts"
import { type Geometry, geometryOf, identity, sameCounts, tidy } from "./marks.ts"
import { meanAt, type Means, meansOf } from "./mean.ts"
import { alignMany, fitsAsWritten } from "./outline.ts"
import {
  background,
  drawnAs,
  type Ends,
  type Guarded,
  inkIn,
  isLiteral,
  mixShades,
  mixSwatches,
  type Paints,
  seen,
  type Shades,
  shadesOf,
  type Space,
  type Swatches,
  swatchesOf
} from "./paint.ts"
import { boxesOf, crossfades, type Held, kindsOf, laidIn, mixedBox } from "./text.ts"

type Mark = Scene.Mark

/** Where among `states` the anchor state is: the first when it is none of them. */
export const placeOf = (states: ReadonlyArray<number>, anchor: number | undefined): number =>
  Option.getOrElse(Array.findFirstIndex(states, (i) => i === (anchor ?? -1)), () => 0)

// ── colours ──────────────────────────────────────────────────────────────────────────────────────────

/** What a mark draws where it draws no paint, as a blend mixes it: clear. */
const CLEAR = "transparent"

/** Whether a paint value draws nothing: none named, or `none`. */
const drawsNone = (v: string | undefined): boolean => v === undefined || v === "none"

/**
 * How one colour of a key blends, read once: the base's own, and its mix at a frame's weights, none where it is the
 * base's own at any. `apart` where the two of a transition draw what no blend of them makes: a gradient at an end, or
 * no paint at all.
 */
interface Colour {
  readonly own: string | undefined
  readonly apart: boolean
  readonly mix?: (frame: Frame) => string | undefined
}

/**
 * A paint some states draw and some draw none of, mixed with clear where none is drawn, each by its weight: the paint
 * fades in and out as premultiplied OKLab mixes `transparent` (spec 02 §3.3), never whole at the heavier side's turn.
 * Where one state alone weighs, that end's paint is drawn as it is; none where no state that draws it weighs anything.
 */
const fadedPaint = (
  values: ReadonlyArray<string | undefined>,
  states: ReadonlyArray<number>,
  paints: Paints
): NonNullable<Colour["mix"]> => {
  const read = Array.map(values, (v) => v === undefined || v === "none" ? CLEAR : v)
  const mix = Array.every(read, (v) => isLiteral(v, paints.isToken))
    ? mixOfShades(shadesOf(read), states)
    : mixOfSwatches(swatchesOf(read, states, paints), states)
  return (frame) => {
    const weighing = Array.filter(values, (_, j) => (frame.ws[states[j] ?? -1] ?? 0) > 0)
    if (Array.every(weighing, drawsNone)) return undefined
    return weighing.length === 1 ? weighing[0] : mix(frame, "oklab")
  }
}

/** The weights of `states` at a frame, a curve past its end taking none under 0. */
const heldBy = (states: ReadonlyArray<number>, { ws }: Frame) => Array.map(states, (i) => Math.max(0, ws[i] ?? 0))

/** Written colours mixed at a frame, in its space unless given. */
const mixOfShades = (shades: Shades, states: ReadonlyArray<number>) => (frame: Frame, space = frame.options.space) =>
  Option.getOrUndefined(mixShades(shades, heldBy(states, frame), space))

/** Palette tokens mixed at a frame, in its space unless given; none where they have no mix. */
const mixOfSwatches =
  (swatches: Swatches | undefined, states: ReadonlyArray<number>) => (frame: Frame, space = frame.options.space) =>
    swatches && mixSwatches(swatches, heldBy(states, frame), frame.paints, space)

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
  if (same && (own === undefined || values.length < 2 || !paints.isToken(own))) return { own, apart: false }
  const key = Array.join(Array.map([own, ...values, ...Array.map(states, String)], (v) => v ?? "\u0001"), "\u0000")
  const known = colours.get(key)
  if (known !== undefined) return known
  const read = (): Colour => {
    if (Array.every(values, drawsNone)) return { own, apart: false }
    if (Array.some(values, drawsNone)) return { own, apart: true, mix: fadedPaint(values, states, paints) }
    if (!same && Array.every(values, (v) => isLiteral(v, paints.isToken))) {
      return { own, apart: false, mix: mixOfShades(shadesOf(Array.map(values, (v) => v ?? "")), states) }
    }
    const swatches = swatchesOf(values, states, paints)
    if (swatches !== undefined) return { own, apart: false, mix: mixOfSwatches(swatches, states) }
    const reads = (v: string | undefined, j: number) =>
      v !== undefined && paints.swatchIn(states[j] ?? -1, v) !== undefined
    return { own, apart: !same && !Array.every(values, reads) }
  }
  const made = read()
  colours.set(key, made)
  return made
}

/** The options a frame reads. */
interface FrameOptions extends TransformOptions {
  readonly space?: Space | undefined
}

/** One frame: the weights, how it reads and names paint, and each colour it has mixed. */
export interface Frame {
  readonly ws: ReadonlyArray<number>
  readonly options: FrameOptions
  readonly paints: Paints
  readonly mixed: Map<Colour, string | undefined>
}

/** A frame at weights `ws`, with nothing mixed yet. */
export const frameOf = (ws: ReadonlyArray<number>, options: FrameOptions, paints: Paints): Frame => ({
  ws,
  options,
  paints,
  mixed: new Map()
})

/** A colour at a frame's weights, mixed the first time the frame asks for it. */
const colourAt = (colour: Colour, frame: Frame): string | undefined => {
  if (colour.mix === undefined) return colour.own
  if (!frame.mixed.has(colour)) frame.mixed.set(colour, colour.mix(frame) ?? colour.own)
  return frame.mixed.get(colour)
}

// ── paint ────────────────────────────────────────────────────────────────────────────────────────────

/** A key's paint, read once. */
interface PaintSlot {
  /** The paint at a frame's weights (`weights`, of the states that hold the key): the base's own where none changes. */
  readonly at: (weights: ReadonlyArray<number>, frame: Frame) => Scene.Paint | undefined
  readonly shown: (weights: ReadonlyArray<number>) => number
  /** Whether a colour of it changes as no blend makes (`Colour.apart`). */
  readonly apart: boolean
}

/**
 * Numbers of each present paint averaged; the base's discrete paint; written colours blended, and palette tokens
 * through the palettes of `states`, the state each present paint is in; a text's or an icon's fill that some states
 * name and some do not read in those as the ink it is drawn in there, its state's token or else black (`Scene.inkOf`); and a
 * paint that some states draw none of faded with clear there (`fadedPaint`).
 */
const paintSlot = (
  marks: ReadonlyArray<Mark>,
  states: ReadonlyArray<number>,
  base: Mark,
  reading: Reading
): PaintSlot => {
  const given = <A>(get: (p: Scene.Paint) => A) => Array.map(marks, (m) => get(m.paint ?? {}))
  /** One number across the paints, `none` where a paint gives none; none where all give one alike. */
  const number = (get: (p: Scene.Paint) => number | undefined, none: number) => {
    const read = given(get)
    if (Array.every(read, (v) => v === read[0])) return undefined
    const means = meansOf(Array.map(read, (v) => [v ?? none]))
    return (weights: ReadonlyArray<number>) => meanAt(means, weights)[0] ?? none
  }
  const own = base.paint
  const fill = colourOf(own?.fill, given((p) => p.fill), states, Scene.inkOf(base), reading)
  const stroke = colourOf(own?.stroke, given((p) => p.stroke), states, undefined, reading)
  const width = number((p) => p.strokeWidth, 1)
  const offset = number((p) => p.dashOffset, 0)
  const fades = reading.options.presence || number((p) => p.opacity, 1) !== undefined
  const still = !fades && !fill.mix && !stroke.mix && !width && !offset
  const shown = shownBy(given((p) => p.opacity ?? 1))
  return {
    apart: fill.apart || stroke.apart,
    shown,
    at: (weights, frame) => {
      if (still) return own
      const filled = colourAt(fill, frame)
      const stroked = colourAt(stroke, frame)
      return {
        ...own,
        ...(filled !== undefined && { fill: filled }),
        ...(stroked !== undefined && { stroke: stroked }),
        ...(width !== undefined && { strokeWidth: Math.max(0, width(weights)) }),
        ...(offset !== undefined && { dashOffset: offset(weights) }),
        ...(fades && { opacity: shown(weights) })
      }
    }
  }
}

/**
 * How much of a key shows: the weights of the states that hold it (all weights sum to one), each times the mark's own
 * opacity there. A curve past its end, whose weights run under 0 and over 1, shows no more than that end does.
 */
const shownBy = (opacity: ReadonlyArray<number>) => (weights: ReadonlyArray<number>): number => {
  let sum = 0
  let total = 0
  for (let j = 0; j < opacity.length; j++) {
    const w = Math.max(0, weights[j] ?? 0)
    sum += (opacity[j] ?? 1) * w
    total += w
  }
  return Number.clamp(total > 1 ? sum / total : sum, { minimum: 0, maximum: 1 })
}

// ── shapes ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * Whether paths of one shape blend point by point as written: each closed contour winds as the anchor's does and fits
 * it best from its own start. A square written from another corner, or the other way round, is fitted first.
 */
const inOrder = (marks: ReadonlyArray<Mark>, anchor: number): boolean => {
  const a = marks[anchor]
  if (a === undefined || !Scene.isPath(a)) return true
  return Array.every(marks, (m) =>
    m === a || !Scene.isPath(m) ||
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
  const shapes = Array.filter(marks, Scene.isShape)
  const outlines = shapes.length === marks.length ? alignMany(Array.map(shapes, Scene.outline), anchor, resample) : []
  if (outlines === undefined || outlines.length < shapes.length) return undefined
  return Array.map(shapes, (m, i) => ({ ...identity(m), _tag: "Path", outline: outlines[i] ?? Scene.outline(m) }))
}

/** Shapes of different kinds or counts as paths of one outline (`aligned`); the marks as they are otherwise. */
const shaped = (marks: ReadonlyArray<Mark>, anchor: number, resample: number | undefined): ReadonlyArray<Mark> => {
  if (marks.length < 2 || !Array.every(marks, Scene.isShape)) return marks
  const first = marks[0]
  const alike = first !== undefined && Array.every(marks, (m) => Predicate.isTagged(m, first._tag)) &&
    (!Scene.isPath(first) || Array.every(marks, (m) => Scene.isPath(m) && sameCounts(m.outline, first.outline))) &&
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
  /** Its transform and pose at any weights; none where the marks are held alike. */
  readonly held: Holding | undefined
  readonly paint: PaintSlot
  /** A cross-faded key's kinds of text (`kindsOf`) and its texts' boxes; none for any other. */
  readonly kinds: ReadonlyArray<Slot>
  readonly boxes: Means
  /** A guarded text's own contrast at each state, at its opacity, against the fill under it there. */
  readonly ends: Ends
}

/** The fill a text is drawn in at a state: the one it names, or the ink it is drawn in there. */
const fillIn = (m: Mark, state: number, paints: Paints): string | undefined => {
  const ink = Scene.inkOf(m)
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
    held: holdingOf(drawn, base, anchor),
    paint: paintSlot(drawn, states, base, reading),
    kinds: fading ? slotsIn(kindsOf(present), reading) : [],
    boxes: boxesOf(fading ? present : []),
    ends: options.guarded && Scene.isText(main) ? endsOf(present, reading) : []
  }
}

/** The slots of some keys' held marks, in order, without those no state holds. */
export const slotsIn = (keys: ReadonlyArray<ReadonlyArray<Held>>, reading: Reading): ReadonlyArray<Slot> =>
  Array.flatMap(keys, (present) => {
    const slot = slotOf(present, reading)
    return slot === undefined ? [] : [slot]
  })

// ── frames ───────────────────────────────────────────────────────────────────────────────────────────

/** The weights of the states that hold a key: the frame's own where every state does. */
export const weightsOf = ({ states }: Slot, { ws }: Frame): ReadonlyArray<number> =>
  states.length === ws.length ? ws : Array.map(states, (i) => ws[i] ?? 0)

/** A key's geometry, transform and pose at a frame's weights, in the base's own paint. */
export const placedAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): Mark => {
  const m = slot.geometry(weights)
  return slot.held === undefined ? m : { ...m, ...slot.held(weights, frame.options) }
}

/** A key's mark at a frame's weights: geometry, transform, pose and paint blended across the states that hold it. */
export const markAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): Mark => {
  const m = slot.geometry(weights)
  const paint = slot.paint.at(weights, frame)
  const held = slot.held?.(weights, frame.options)
  // Told apart, not spread as nothing: a spread of none costs a frame a third of its time (bench/measure.ts, `motion`).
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
  const held = slot.held?.(weights, frame.options)
  const paint = slot.paint.at(weights, frame)
  return Array.flatMap(slot.kinds, (kind) => {
    const own = weightsOf(kind, frame)
    const m = kind.geometry(own)
    if (!Scene.isText(m)) return []
    const mark: Scene.Text = {
      ...laidIn(m, box),
      paint: { ...paint, opacity: kind.paint.shown(own) },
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
