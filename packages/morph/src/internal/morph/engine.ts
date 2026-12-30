/**
 * The one engine marks blend by: a key's marks, one for each state that holds it, drawn at any weights. A key's marks
 * are read once into a `Slot`: their geometry as numbers, shapes brought to one outline, transforms and poses taken
 * apart, colours read to OKLab, a text's contrast at each state. A frame is then arithmetic over the slot at the
 * weights given (`markAt`), and only what changes between the marks is worked out: the rest is the base's own. Marks of
 * a key that no blend turns into one another (other words, another picture, a dash, a head, an effect, a gradient, a
 * clip) are its kinds, each drawn at its own presence (`crossedAt`). Plain.
 */
import * as Patch from "@effect-diagram/doc/Patch"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"
import * as Struct from "effect/Struct"
import { type Holding, holdingOf, type TransformOptions } from "./held.ts"
import {
  defined,
  type Geometry,
  geometryOf,
  identity,
  piecesOf,
  refilled,
  sameCounts,
  type Shape,
  tidy
} from "./marks.ts"
import { meanAt, type Means, meansOf, mostOf } from "./mean.ts"
import { alignMany, fitsAsWritten, turnedTo } from "./outline.ts"
import {
  BLACK,
  drawnAs,
  type Ends,
  floorsOf,
  type Ground,
  type Guarded,
  inkIn,
  mixingOf,
  type Paints,
  sameSwatch,
  seen,
  type Space,
  standsOn
} from "./paint.ts"
import { isAtEndOf } from "./pair.ts"
import { boxesOf, type Held, kindsOf, laidIn, mixedBox } from "./text.ts"

type Mark = Scene.Mark

/** Where among `states` the anchor state is: the first when it is none of them. */
export const placeOf = (states: ReadonlyArray<number>, anchor: number | undefined): number =>
  Option.getOrElse(Array.findFirstIndex(states, (i) => i === (anchor ?? -1)), () => 0)

// ── colours ──────────────────────────────────────────────────────────────────────────────────────────

/** What a mark draws where it draws no paint, as a blend mixes it: clear. */
const CLEAR = "transparent"

/** Whether a paint value draws nothing: none named, or `none`. */
const drawsNone = (v: string | undefined): boolean => v === undefined || v === "none"

/** How one colour of a key blends, read once: the base's own, and its mix at a frame's weights where that differs. */
interface Colour {
  readonly own: string | undefined
  readonly mix?: (frame: Frame) => string | undefined
}

/**
 * A paint some states draw and some draw none of, mixed with clear where none is drawn, each by its weight: the paint
 * fades in and out as premultiplied OKLab mixes `transparent` (spec 02 §3.3), never whole at the heavier side's turn.
 * Where one state alone weighs, that end's paint is drawn as it is; `none` where no state that draws it weighs, as
 * while a transition's curve stands at 0 or runs under it.
 */
const fadedPaint = (
  values: ReadonlyArray<string | undefined>,
  states: ReadonlyArray<number>,
  paints: Paints
): NonNullable<Colour["mix"]> => {
  const read = Array.map(values, (v) => v === undefined || v === "none" ? CLEAR : v)
  const mix = mixingOf(read, states, paints)
  return (frame) => {
    const weighing = Array.filter(states, (i) => (frame.ws[i] ?? 0) > 0)
    const drawn = Array.filter(weighing, (i) => !drawsNone(values[states.indexOf(i)]))
    const [only] = drawn
    if (only === undefined) return "none"
    return weighing.length > 1
      ? mix?.(heldBy(states, frame), frame.paints, "oklab")
      : drawnAs(frame.paints, only, values[states.indexOf(only)] ?? CLEAR)
  }
}

/** The weights of `states` at a frame, a curve past its end taking none under 0. */
export const heldBy = (states: ReadonlyArray<number>, { ws }: Pick<Frame, "ws">): ReadonlyArray<number> =>
  Array.map(states, (i) => Math.max(0, ws[i] ?? 0))

/** The options a key's marks are read by; every other is read by the frame. */
export interface Shaping {
  readonly anchor: number | undefined
  readonly resample: number | undefined
  /** Whether the contrast guard will ask for the texts' own contrasts. */
  readonly guarded: boolean
  /**
   * Whether the keys are a transition's pairs, and no blend's: the later mark's name and paint are drawn throughout, a
   * line that is one in both keeps its direction, and an opacity is written only where it changes, not at every frame.
   */
  readonly settled: boolean
}

/** What reading marks needs: their states, heaviest first, how those read paint, the options, and the colours so far. */
export interface Reading {
  readonly states: ReadonlyArray<Pick<Scene.Scene, "marks">>
  readonly ranked: ReadonlyArray<number>
  readonly options: Shaping
  readonly paints: Paints
  /** What each state's texts can stand on, where the contrast guard will ask. */
  readonly grounds: ReadonlyArray<ReadonlyArray<Ground>>
  readonly colours: Map<string, Colour>
  /**
   * Whether a state's look has a finish, which paints a mark by the names it gives and knows none for a mix: what a mark
   * is painted with and made of is then the nearer state's, and changes once, half way.
   */
  readonly finished: boolean
}

/** Whether an ink reads in every one of `states` as in the blend's palette, black in one that lacks it. */
const inkAlike = (ink: string, states: ReadonlyArray<number>, paints: Paints): boolean => {
  const drawn = paints.swatchOf(ink) ?? { light: BLACK }
  return Array.every(states, (i) => sameSwatch(paints.swatchIn(i, inkIn(ink, i, paints)) ?? drawn, drawn))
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
  { colours, finished, paints }: Reading
): Colour => {
  // A text no state names a fill for is its ink's own wherever the states' palettes read that ink alike.
  const values = ink === undefined || (Array.every(named, (v) => v === undefined) && inkAlike(ink, states, paints))
    ? named
    : Array.map(named, (v, j) => v ?? inkIn(ink, states[j] ?? -1, paints))
  // Most colours never change and read alike everywhere: they need no name to be found by again.
  const same = Array.every(values, (v) => v === own)
  if (same && (finished || own === undefined || !paints.isToken(own))) return { own }
  if (finished) return { own, mix: (frame) => values[mostOf(heldBy(states, frame))] ?? "none" }
  // One every state reads alike is drawn as the first reads it, whatever the blend's palette makes of its name.
  const asRead = (value = own, state = states[0] ?? -1): Colour =>
    value === undefined || drawnAs(paints, state, value) === (own ?? ink)
      ? { own }
      : { own, mix: (frame) => drawnAs(frame.paints, state, value) }
  if (values.length < 2) return asRead(values[0])
  const key = Array.join(
    Array.map([own, ...values, ...Array.map(states, (i) => `${i}`)], (v) => v ?? "\u0001"),
    "\u0000"
  )
  const known = colours.get(key)
  if (known !== undefined) return known
  const read = (): Colour => {
    if (Array.every(values, drawsNone)) return { own }
    if (Array.some(values, drawsNone)) return { own, mix: fadedPaint(values, states, paints) }
    const mix = mixingOf(values, states, paints)
    return mix === undefined
      ? asRead(values[0])
      : { own, mix: (frame) => mix(heldBy(states, frame), frame.paints, frame.options.space) }
  }
  const made = read()
  colours.set(key, made)
  return made
}

/** The options a frame reads: how transforms and colours blend. */
export interface FrameOptions extends TransformOptions {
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
  /** The base's paint, as the base draws it. */
  readonly own: Scene.Paint | undefined
  /** The paint at a frame's weights (`weights`, of the states that hold the key): the base's own where none changes. */
  readonly at: (weights: ReadonlyArray<number>, frame: Frame) => Scene.Paint | undefined
  readonly shown: (weights: ReadonlyArray<number>) => number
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
  const fades = !reading.options.settled || marks.length < reading.ranked.length ||
    number((p) => p.opacity, 1) !== undefined
  const still = !fades && !fill.mix && !stroke.mix && !width && !offset
  const shown = shownBy(given((p) => p.opacity ?? 1))
  return {
    own,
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
 * How the pieces of a text that `marks` draw alike are coloured, in their order; none where no frame changes one. A
 * piece that names no colour is drawn as its text is, so beside one that does it blends from its text's.
 */
const pieceColours = (
  marks: ReadonlyArray<Mark>,
  states: ReadonlyArray<number>,
  base: Mark,
  reading: Reading
): ReadonlyArray<Colour> | undefined => {
  const pieces = Array.map(marks, piecesOf)
  const colours = Array.map(piecesOf(base), ({ fill }, k): Colour => {
    const named = Array.map(pieces, (own) => own[k]?.fill)
    if (Array.every(named, (v) => v === undefined)) return { own: undefined }
    const drawn = Array.map(named, (v, j) => v ?? marks[j]?.paint?.fill)
    return colourOf(fill ?? base.paint?.fill, drawn, states, Scene.inkOf(base), reading)
  })
  return Array.some(colours, ({ mix }) => mix !== undefined) ? colours : undefined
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

/**
 * What a finish reads of a mark beside its paint, across a key's marks: what it is made of and what it stands on, the
 * nearer state's, and the numbers those that give one mix to: the one it tells, how much of it is drawn, and how much of
 * what is not its line shows. None where no finish reads them, or the marks say the same.
 */
const readAs = (
  marks: ReadonlyArray<Mark>,
  { finished }: Reading
): ((m: Mark, weights: ReadonlyArray<number>) => Mark) | undefined => {
  const says = ({ drawn, made, on, shown }: Mark) => [drawn, made, on, shown]
  if (!finished || Array.every(marks, (m) => Patch.same(says(m), says(marks[0] ?? m)))) return undefined
  const number = (get: (m: Mark) => number | undefined) =>
    Option.map(
      Option.all(Array.map(marks, (m) => Option.fromUndefinedOr(get(m)))),
      (all) => meansOf(Array.map(all, (v) => [v]))
    )
  const tone = number((m) => m.made?.tone)
  const drawn = Array.some(marks, (m) => m.drawn !== undefined) ? number((m) => m.drawn ?? 1) : Option.none()
  const shown = Array.some(marks, (m) => m.shown !== undefined) ? number((m) => m.shown ?? m.drawn ?? 1) : Option.none()
  return (m, weights) => {
    // A curve past its end draws and tells no more than that end does.
    const ws = Array.map(weights, (w) => Math.max(0, w))
    const at = (means: Option.Option<Means>) => Option.getOrUndefined(Option.map(means, (n) => meanAt(n, ws)[0]))
    const { made, on } = marks[mostOf(ws)] ?? m
    return defined({
      ...m,
      on,
      drawn: at(drawn),
      shown: at(shown),
      made: made && defined({ ...made, tone: at(tone) ?? made.tone })
    })
  }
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

/** Whether two marks are one line, of one id or part: its start answers to one part and its end to another. */
const oneLine = (a: Mark, m: Mark): boolean => m.id === a.id || (m.part !== undefined && m.part === a.part)

/** Whether a line has a head or a tail, in its paint or as one of `marks`: turned round, it would come off it. */
const hasEnds = (m: Mark, marks: ReadonlyArray<Mark>): boolean =>
  Scene.isLine(m) &&
  (m.paint?.head !== undefined || m.paint?.tail !== undefined || Array.some(marks, isAtEndOf(m)))

/** `m` with its lines run to meet the anchor's, where both are paths. */
const asRunBy = (a: Mark, m: Shape): Shape =>
  Scene.isPath(a) && Scene.isPath(m) ? { ...m, outline: turnedTo(a.outline, m.outline) } : m

/**
 * Shapes of different kinds or counts as paths of one outline, each fitted to the anchor's, none where they cannot be;
 * the marks as they are otherwise. `drawnIn` is the state each is in. One line keeps its direction in every state,
 * however it turns, and one that becomes another line is run to meet it: a blend leaves it where either has a head or a
 * tail (`hasEnds`), a transition does not.
 */
const shaped = (
  held: ReadonlyArray<Mark>,
  drawnIn: ReadonlyArray<number>,
  anchor: number,
  { options, states }: Reading
): ReadonlyArray<Mark> | undefined => {
  const first = held[0]
  if (first === undefined || held.length < 2 || !Array.every(held, Scene.isShape)) return held
  const lead = held[anchor] ?? first
  const ended = (j: number) => !options.settled && hasEnds(held[j] ?? lead, states[drawnIn[j] ?? -1]?.marks ?? [])
  const keeps = Array.map(held, (m, j) => oneLine(lead, m) || ended(anchor) || ended(j))
  const marks = Array.map(held, (m, j) => (keeps[j] === true ? m : asRunBy(lead, m)))
  const alike = Array.every(marks, (m) => Predicate.isTagged(m, first._tag)) &&
    (!Scene.isPath(first) || Array.every(marks, (m) => Scene.isPath(m) && sameCounts(m.outline, first.outline))) &&
    inOrder(marks, anchor)
  if (alike) return marks
  const outlines = alignMany(Array.map(marks, Scene.outline), anchor, options.resample, keeps)
  return outlines && Array.map(marks, (m, i) => ({
    ...identity(m),
    _tag: "Path",
    outline: outlines[i] ?? Scene.outline(m)
  }))
}

// ── kinds ────────────────────────────────────────────────────────────────────────────────────────────

/** What a paint says that no number mixes, and what of one mixes beside its opacity. */
const DISCRETE = ["head", "tail", "blend", "cap", "dash"] as const
const MIXED = ["fill", "stroke", "strokeWidth", "dashOffset"] as const

/** Whether the colours of two marks mix, a text's pieces' too: each one that reads or none, or one name in both. */
const coloursMix = (paints: Paints) => ([a, i]: Held, [b, j]: Held): boolean => {
  const x = a.paint ?? {}
  const y = b.paint ?? {}
  const other = piecesOf(b)
  // A gradient reads as no colour: it blends only with itself.
  const reads = (state: number, v: string | undefined) => v === undefined || drawsNone(v) || paints.swatchIn(state, v)
  const mixes = (v: string | undefined, w: string | undefined) => v === w || (reads(i, v) && reads(j, w))
  return Boolean(mixes(x.fill, y.fill) && mixes(x.stroke, y.stroke)) &&
    Array.every(piecesOf(a), (p, k) => Boolean(mixes(p.fill ?? x.fill, other[k]?.fill ?? y.fill)))
}

/** Whether two marks are painted and cut in what a blend can mix: their colours (`coloursMix`), the rest alike. */
const paintedAlike = (paints: Paints) => (one: Held, other: Held): boolean => {
  const [a] = one
  const [b] = other
  if (a.paint === b.paint && a.clip === b.clip && piecesOf(a).length === 0) return true
  const x = a.paint ?? {}
  const y = b.paint ?? {}
  return coloursMix(paints)(one, other) &&
    Array.every(DISCRETE, (k) => Patch.same(x[k], y[k])) &&
    Patch.same(Array.ensure(x.effect ?? []), Array.ensure(y.effect ?? [])) && Patch.same(a.clip, b.clip)
}

/** Whether two marks draw one thing between them: shapes one outline (`whole`), a text, an icon or a picture itself. */
const drawAlike = (a: Mark, b: Mark, whole: boolean): boolean => {
  return a === b || (Scene.isShape(a) ? whole && Scene.isShape(b) : Scene.alike(a, b))
}

// ── slots ────────────────────────────────────────────────────────────────────────────────────────────

/** One key across the states that hold it: what its mark blends from at any weights, read once. */
export interface Slot {
  /** Each state's mark, and the state it is in. */
  readonly marks: ReadonlyArray<Mark>
  readonly states: ReadonlyArray<number>
  /** The marks as they blend, shapes brought to one outline (`shaped`); none where they cannot be. */
  readonly shapes: ReadonlyArray<Mark> | undefined
  /** The heaviest state's mark, and its geometry across the marks it blends with. */
  readonly main: Mark
  readonly geometry: Geometry
  /** Its transform and pose at any weights; none where the marks are held alike. */
  readonly held: Holding | undefined
  readonly paint: PaintSlot
  /** The colours of its text's pieces (`pieceColours`), for a key of one kind. */
  readonly pieces: ReadonlyArray<Colour> | undefined
  /** A mark as a finish reads it at any weights (`readAs`); none where nothing of that changes. */
  readonly read: ReturnType<typeof readAs>
  /** A key's kinds (`kindsOf`) where it has more than one, and its texts' boxes where their words differ. */
  readonly kinds: ReadonlyArray<Slot>
  readonly boxes: Means | undefined
  /**
   * Whether its kinds are drawn in the colours and widths the key's marks mix to, as one mark is: in a blend, wherever
   * those mix, so no colour goes over with the key's name; in a transition, texts that differ in their words alone.
   */
  readonly mixes: boolean
  /** A guarded text's own contrast at each state, at its opacity, against the fill under it there. */
  readonly ends: Ends
}

/** The fill a text is drawn in at a state: the one it names, or the ink it is drawn in there. */
const fillIn = (m: Mark, state: number, paints: Paints): string | undefined => {
  const ink = Scene.inkOf(m)
  return m.paint?.fill ?? (ink === undefined ? undefined : inkIn(ink, state, paints))
}

/** Each state's own contrast for a text (`Slot.ends`): its colour as that state's palette reads it, light and dark. */
const endsOf = (present: ReadonlyArray<Held>, { grounds, paints, states }: Reading): Ends =>
  Array.flatMap(present, ([p, i]) => {
    const under = standsOn(grounds[i] ?? [], p, states[i]?.marks.indexOf(p) ?? -1)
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
 * when no state holds it.
 */
const slotOf = (present: ReadonlyArray<Held>, reading: Reading): Slot | undefined => {
  const { options, paints, ranked } = reading
  const marks = Array.map(present, ([m]) => m)
  const states = Array.map(present, ([, i]) => i)
  const at = Option.match(Array.findFirst(ranked, (i) => states.includes(i)), {
    onNone: () => -1,
    onSome: (i) => states.indexOf(i)
  })
  const main = marks[at]
  if (main === undefined) return undefined
  const anchor = placeOf(states, options.anchor)
  const shapes = shaped(marks, states, anchor, reading)
  const drawn = Array.map(shapes ?? marks, tidy)
  const base = drawn[at] ?? tidy(main)
  const painted = paintedAlike(paints)
  const kinds = kindsOf(present, (a, b) => drawAlike(a[0], b[0], shapes !== undefined) && painted(a, b))
  const crosses = kinds.length > 1
  const words = crosses && Array.every(marks, Scene.isText) && !Array.every(marks, (m) => drawAlike(main, m, false))
  const lead: Held = [main, states[at] ?? -1]
  const mixes = options.settled
    ? words && Array.every(present, (held) => painted(lead, held))
    : crosses &&
      Array.every(present, (held) => Scene.inkOf(held[0]) === Scene.inkOf(main) && coloursMix(paints)(lead, held))
  // A kind stands where the whole key does; one of the key's words is laid in the box they all mix to instead.
  const standing = (kind: Slot): Slot =>
    words ? kind : { ...kind, geometry: geometryOf(drawn[marks.indexOf(kind.main)] ?? base, drawn) }
  return {
    marks,
    states,
    shapes,
    main,
    geometry: geometryOf(base, drawn),
    held: holdingOf(drawn, base, anchor),
    paint: paintSlot(drawn, states, base, reading),
    pieces: crosses ? undefined : pieceColours(drawn, states, base, reading),
    read: readAs(drawn, reading),
    kinds: crosses ? Array.map(slotsIn(kinds, reading), standing) : [],
    boxes: words ? boxesOf(present) : undefined,
    mixes,
    ends: options.guarded && Scene.isText(main) ? endsOf(present, reading) : []
  }
}

/** The slots of some keys' held marks, in order, without those no state holds. */
export const slotsIn = (keys: ReadonlyArray<ReadonlyArray<Held>>, reading: Reading): ReadonlyArray<Slot> =>
  Array.flatMap(keys, (present) => {
    const slot = slotOf(present, reading)
    return slot === undefined ? [] : [slot]
  })

/**
 * How the pairs of shapes among some slots met, counted: outlines matched point by point, outlines cross-faded as no
 * match was found, the contours matched, those one shape lacks (grown from a point), those brought to a count of points
 * other than their own (cut, closed or retraced), and the points each matched outline moves.
 */
export const outlinesOf = (slots: ReadonlyArray<Slot>) => {
  const met = Array.flatMap(slots, ({ marks, shapes }) => {
    const [a, b] = Array.filter(marks, Scene.isShape)
    if (a === undefined || b === undefined || (Predicate.isTagged(b, a._tag) && !Scene.isPath(a))) return []
    const [from, to] = Array.map(Array.filter(shapes ?? [], Scene.isPath), (m) => m.outline.contours)
    return [{ from, to, was: Scene.outline(a).contours, will: Scene.outline(b).contours }]
  })
  const matched = Array.flatMap(met, ({ from, to, was, will }) => from && to ? [{ from, to, was, will }] : [])
  const count = (c: Scene.Contour | undefined) => c?.points.length
  return {
    outlinesAligned: matched.length,
    outlinesFaded: met.length - matched.length,
    contours: Number.sumAll(Array.map(matched, ({ from }) => from.length)),
    contoursGrown: Number.sumAll(Array.map(matched, ({ was, will }) => Math.abs(was.length - will.length))),
    contoursResampled: Number.sumAll(
      Array.map(
        matched,
        ({ from, to, was, will }) =>
          Array.filter(from, (c, k) => count(c) !== count(was[k]) || count(to[k]) !== count(will[k])).length
      )
    ),
    points: Number.sumAll(Array.flatMap(matched, ({ from }) => Array.map(from, (c) => c.points.length / 2)))
  }
}

// ── frames ───────────────────────────────────────────────────────────────────────────────────────────

/** The weights of the states that hold a key: the frame's own where every state does. */
export const weightsOf = ({ states }: Slot, { ws }: Frame): ReadonlyArray<number> =>
  states.length === ws.length ? ws : Array.map(states, (i) => ws[i] ?? 0)

/** What a key's mark draws at a frame's weights, before its paint: its geometry, its text's pieces in their colours. */
const drawnAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): Mark => {
  const { geometry, pieces, read } = slot
  const m = read === undefined ? geometry(weights) : read(geometry(weights), weightsOf(slot, frame))
  if (pieces === undefined) return m
  return refilled(m, (named, k) => {
    const colour = pieces[k]
    return colour === undefined ? named : colourAt(colour, frame) ?? named
  })
}

/** A key's mark at a frame's weights: geometry, transform, pose and paint blended across the states that hold it. */
export const markAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): Mark => {
  const m = drawnAt(slot, weights, frame)
  const paint = slot.paint.at(weights, frame)
  const held = slot.held?.(weights, frame.options)
  // Told apart, not spread as nothing: a spread of none costs a frame a third of its time (bench/measure.ts, `motion`).
  if (paint === undefined || paint === m.paint) return held === undefined ? m : { ...m, ...held }
  return held === undefined ? { ...m, paint } : { ...m, paint, ...held }
}

/** One of a key's marks as a frame draws it: how much of it its states' weights draw, and what the guard reads it by. */
export interface Drawn {
  readonly mark: Mark
  readonly presence: number
  readonly slot: Slot
  readonly weights: ReadonlyArray<number>
}

/**
 * A key's kinds, in the order each first comes: each at its own presence where the key stands, with its own dash, ends,
 * effect and clip, in the colours and widths the key's marks mix to (`Slot.mixes`) or its own; texts that differ in
 * their words, laid in the box they mix to (`laidIn`). So the box and its colour move through the mix as any mark's do,
 * and either end is that end's mark alone.
 */
export const crossedAt = (slot: Slot, weights: ReadonlyArray<number>, frame: Frame): ReadonlyArray<Drawn> => {
  const box = slot.boxes && mixedBox(slot.boxes, weights)
  const held = slot.held?.(weights, frame.options)
  const paint = slot.mixes ? slot.paint.at(weights, frame) : undefined
  const mixed = paint && Struct.pick(paint, MIXED)
  return Array.map(slot.kinds, (kind) => {
    const own = weightsOf(kind, frame)
    const m = drawnAt(kind, box === undefined ? weights : own, frame)
    const painted = mixed ? { ...kind.paint.own, ...mixed } : kind.paint.at(own, frame)
    const mark = {
      ...(box !== undefined && Scene.isText(m) ? laidIn(m, box) : m),
      paint: { ...painted, opacity: kind.paint.shown(own) },
      ...held
    }
    return { mark, presence: Number.sumAll(own), ...(slot.mixes ? { slot, weights } : { slot: kind, weights: own }) }
  })
}

/**
 * What the contrast guard holds a text to: the colours it blends from (a token as its state's palette reads it, a text
 * that names none in its ink), by weight, and its floor, `min` or the lowest of its states' own contrasts (`Slot.ends`).
 * None when none of its fills reads as a colour.
 */
export const guardedAt = (
  { ends, marks, states }: Slot,
  weights: ReadonlyArray<number>,
  min: number,
  paints: Paints
): Guarded | undefined => {
  const colours = Array.flatMap(marks, (m, j) => {
    const state = states[j] ?? -1
    const fill = fillIn(m, state, paints)
    return fill === undefined || paints.swatchIn(state, fill) === undefined
      ? []
      : [[drawnAs(paints, state, fill), weights[j] ?? 0] as const]
  })
  return colours.length === 0 ? undefined : { colours, floor: floorsOf(min, ends) }
}
