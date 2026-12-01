/**
 * Emotes: marks drawn over or beside the character's head, as a comic draws them: `!`, `?`, `!?`, a sparkle, a
 * sweat drop, Zzz, dizzy stars, a heart and an anger mark. Each is a picture of plain marks in the character's style,
 * its line, its tones and its effects, so it looks drawn by the same hand. Each lives over a share `p` of its time,
 * from 0 to 1: it pops in with an overshoot, wobbles a little while it holds, and fades or floats off. It is placed
 * from the character's state, over the head's top on the side the head turns away from, so it never covers what the
 * character looks at, at any size. Every function is pure, so a film seeks to any time.
 *
 * @since 0.1.0
 */
import type { Mark } from "../../src/index.ts"
import { draw as drawCharacter, type State } from "./Draw.ts"
import * as Layout from "./Layout.ts"
import { backOut, clamp, smooth } from "./Motion.ts"
import type * as Rig from "./Rig.ts"
import * as Shapes from "./Shapes.ts"
import * as Style from "./Style.ts"
import * as Styles from "./styles/index.ts"

type Segments = ReadonlyArray<Mark.Segment>

/**
 * The emotes there are.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Kind = "exclaim" | "question" | "interrobang" | "sparkle" | "sweat" | "zzz" | "dizzy" | "heart" | "anger"

/**
 * Every emote, in the order a sheet shows them.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const KINDS: ReadonlyArray<Kind> = ["exclaim", "question", "interrobang", "sparkle", "sweat", "zzz", "dizzy", "heart", "anger"]

/**
 * The emotes a sign names, so a score can write `!`, `?` or `!?`.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const SIGNS: Readonly<Record<string, Kind>> = { "!": "exclaim", "?": "question", "!?": "interrobang", "?!": "interrobang" }

/**
 * The emote a name or a sign names, or none.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const kindOf = (name: string): Kind | undefined => SIGNS[name] ?? KINDS.find((kind) => kind === name)

// ---------------------------------------------------------------------------------------------- where

/**
 * Where an emote goes: the head's highest point, its top corner on the emote's side, which side that is (1 the
 * picture's right, -1 its left), how big a unit of the character is, in pixels, and how wide the style's line is
 * drawn, as a share of its width. In the character's own picture the line is 1.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spot = Readonly<{ top: Mark.Point; corner: Mark.Point; side: 1 | -1; size: number; line: number }>

/**
 * The side the head turns away from: the right of the picture when its face turns to the left, as a positive turn
 * turns it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const sideOf = (model: Rig.Model): 1 | -1 => (model.body.yaw + model.body.turn >= 0 ? 1 : -1)

/**
 * Where an emote goes over a model, in its picture: over its head, on the side the head turns away from or the side
 * given, at its size. It follows the box as it squashes, leans, tips and hops.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const spotOf = (model: Rig.Model, side?: 1 | -1): Spot => {
  const crown = Layout.crownOf(model)
  const s = side ?? sideOf(model)
  return { top: crown.top, corner: s > 0 ? crown.right : crown.left, side: s, size: Layout.PICTURE.unit * model.body.size, line: 1 }
}

/**
 * A spot carried into another frame, as a studio places the character's picture: its top-left corner at `x` and `y`
 * and its pixels `scale` times as big.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const spotIn = (spot: Spot, place: Readonly<{ x: number; y: number; scale: number }>): Spot => {
  const at = (p: Mark.Point): Mark.Point => ({ x: place.x + p.x * place.scale, y: place.y + p.y * place.scale })
  return { top: at(spot.top), corner: at(spot.corner), side: spot.side, size: spot.size * place.scale, line: spot.line * place.scale }
}

// ---------------------------------------------------------------------------------------------- life

/**
 * How an emote lives, in seconds: how long it takes to pop in and how far past its size it overshoots; how long it
 * takes to go, and how, `pop` shrinking away, `float` rising as it fades, `fade` in place; and its wobble while it
 * holds, in radians and turns a second.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Living = Readonly<{ in: number; overshoot: number; out: number; leave: "pop" | "float" | "fade"; wobble: number; freq: number }>

/**
 * Each emote's life: a `!` snaps in and pops away, a `?` rocks and floats off, a sweat drop slides and fades.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const LIVES: Readonly<Record<Kind, Living>> = {
  exclaim: { in: 0.16, overshoot: 0.35, out: 0.18, leave: "pop", wobble: 0.05, freq: 2.6 },
  question: { in: 0.22, overshoot: 0.2, out: 0.35, leave: "float", wobble: 0.12, freq: 1.3 },
  interrobang: { in: 0.16, overshoot: 0.3, out: 0.2, leave: "pop", wobble: 0.07, freq: 2 },
  sparkle: { in: 0.2, overshoot: 0.25, out: 0.3, leave: "fade", wobble: 0, freq: 0 },
  sweat: { in: 0.2, overshoot: 0.15, out: 0.3, leave: "fade", wobble: 0.05, freq: 1.5 },
  zzz: { in: 0.3, overshoot: 0, out: 0.4, leave: "fade", wobble: 0, freq: 0 },
  dizzy: { in: 0.25, overshoot: 0.2, out: 0.3, leave: "fade", wobble: 0, freq: 0 },
  heart: { in: 0.2, overshoot: 0.3, out: 0.4, leave: "float", wobble: 0.06, freq: 1.1 },
  anger: { in: 0.14, overshoot: 0.4, out: 0.2, leave: "pop", wobble: 0.04, freq: 2.2 }
}

/**
 * An emote at a share of its life: how much it shows, from 0 to 1; its size, as a share of its own, past 1 as it
 * overshoots; how far it is turned, in radians; how far it has risen, in units of the character; and how many
 * seconds into its life it is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Life = Readonly<{ shown: number; scale: number; turn: number; rise: number; time: number }>

const TAU = Math.PI * 2

/**
 * An emote's life at a share `p` of its time, `dur` seconds long: popped in by `LIVES`' overshoot, wobbling while it
 * holds, and going as its kind goes. Nothing shows at 0 and at 1.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const lifeOf = (kind: Kind, p: number, dur = 1.2): Life => {
  const living = LIVES[kind]
  const length = Math.max(0.1, dur)
  const s = clamp(p, 0, 1) * length
  if (p <= 0 || p >= 1) return { shown: 0, scale: 0, turn: 0, rise: 0, time: s }
  const inFor = Math.min(living.in, length * 0.3)
  const outFor = Math.min(living.out, length * 0.35)
  const popped = living.overshoot > 0 ? backOut(s / inFor, living.overshoot) : smooth(s / inFor)
  const leaving = smooth((s - (length - outFor)) / outFor)
  const settled = Math.min(1, s / inFor)
  // A `!` jolts as it lands, then sways a little.
  const jolt = kind === "exclaim" || kind === "interrobang" ? 0.16 * Math.exp(-s / 0.12) * Math.sin(TAU * 7 * s) : 0
  const turn = jolt + living.wobble * Math.sin(TAU * living.freq * s) * settled
  const scale = living.leave === "pop" ? Math.max(0, popped * (1 + 0.18 * Math.sin(Math.PI * leaving)) * (1 - leaving)) : popped
  const shown = Math.min(1, s / (inFor * 0.4)) * (living.leave === "pop" ? 1 - smooth((leaving - 0.6) / 0.4) : 1 - leaving)
  return { shown: clamp(shown, 0, 1), scale, turn, rise: living.leave === "float" ? 0.3 * leaving : 0, time: s }
}

// ---------------------------------------------------------------------------------------------- shapes

const KAPPA = 0.5523

/** A rod round at both ends, `r1` at its top `a` and `r2` at its foot `b`, in local units, y up. */
const wedge = (a: Mark.Point, r1: number, b: Mark.Point, r2: number): Segments => {
  const [k1, k2] = [r1 * KAPPA, r2 * KAPPA]
  return [
    ["M", b.x - r2, b.y],
    ["L", a.x - r1, a.y],
    ["C", a.x - r1, a.y + k1, a.x - k1, a.y + r1, a.x, a.y + r1],
    ["C", a.x + k1, a.y + r1, a.x + r1, a.y + k1, a.x + r1, a.y],
    ["L", b.x + r2, b.y],
    ["C", b.x + r2, b.y - k2, b.x + k2, b.y - r2, b.x, b.y - r2],
    ["C", b.x - k2, b.y - r2, b.x - r2, b.y - k2, b.x - r2, b.y],
    ["Z"]
  ]
}

const sub = (a: Mark.Point, b: Mark.Point): Mark.Point => ({ x: a.x - b.x, y: a.y - b.y })
const plus = (a: Mark.Point, b: Mark.Point, k = 1): Mark.Point => ({ x: a.x + b.x * k, y: a.y + b.y * k })
const unit = (a: Mark.Point): Mark.Point => {
  const length = Math.hypot(a.x, a.y)
  return length < 1e-9 ? { x: 1, y: 0 } : { x: a.x / length, y: a.y / length }
}

/** A smooth curve through points, as cubics a Catmull-Rom spline gives, starting where the path already is. */
const through = (points: ReadonlyArray<Mark.Point>): Segments =>
  points.slice(1).map((to, at): Mark.Segment => {
    const from = points[at] ?? to
    const before = points[at - 1] ?? from
    const after = points[at + 2] ?? to
    const c1 = plus(from, sub(to, before), 1 / 6)
    const c2 = plus(to, sub(after, from), -1 / 6)
    return ["C", c1.x, c1.y, c2.x, c2.y, to.x, to.y]
  })

/** A round end of a ribbon, from one side to the other about `p`, bulging along `d`. */
const cap = (p: Mark.Point, d: Mark.Point, n: Mark.Point, r: number): Segments => {
  const k = r * KAPPA
  const a = plus(p, n, r)
  const tip = plus(p, d, r)
  const b = plus(p, n, -r)
  return [
    ["C", a.x + d.x * k, a.y + d.y * k, tip.x + n.x * k, tip.y + n.y * k, tip.x, tip.y],
    ["C", tip.x - n.x * k, tip.y - n.y * k, b.x + d.x * k, b.y + d.y * k, b.x, b.y]
  ]
}

/** A stroke `half` wide each way along a line through points, with round ends, as one outline a style fills and strokes. */
const ribbon = (points: ReadonlyArray<Mark.Point>, half: number): Segments => {
  const normals = points.map((p, at) => {
    const d = unit(sub(points[Math.min(points.length - 1, at + 1)] ?? p, points[Math.max(0, at - 1)] ?? p))
    return { x: -d.y, y: d.x }
  })
  const left = points.map((p, at) => plus(p, normals[at] ?? { x: 0, y: 1 }, half))
  const right = points.map((p, at) => plus(p, normals[at] ?? { x: 0, y: 1 }, -half)).reverse()
  const [first, last] = [points[0] ?? { x: 0, y: 0 }, points[points.length - 1] ?? { x: 0, y: 0 }]
  const [nFirst, nLast] = [normals[0] ?? { x: 0, y: 1 }, normals[normals.length - 1] ?? { x: 0, y: 1 }]
  const start = left[0] ?? first
  return [
    ["M", start.x, start.y],
    ...through(left),
    ...cap(last, { x: nLast.y, y: -nLast.x }, nLast, half),
    ...through(right),
    ...cap(first, { x: -nFirst.y, y: nFirst.x }, { x: -nFirst.x, y: -nFirst.y }, half),
    ["Z"]
  ]
}

/** A four-pointed sparkle about a point, its sides drawn in toward the middle. */
const sparkle = (c: Mark.Point, r: number): Segments => {
  const k = r * 0.22
  return [
    ["M", c.x, c.y + r],
    ["C", c.x, c.y + k, c.x + k, c.y, c.x + r, c.y],
    ["C", c.x + k, c.y, c.x, c.y - k, c.x, c.y - r],
    ["C", c.x, c.y - k, c.x - k, c.y, c.x - r, c.y],
    ["C", c.x - k, c.y, c.x, c.y + k, c.x, c.y + r],
    ["Z"]
  ]
}

/** A five-pointed star about a point, one point up. */
const star = (c: Mark.Point, r: number): Segments => [
  ...Array.from({ length: 10 }, (_, at): Mark.Segment => {
    const angle = Math.PI / 2 + (at * Math.PI) / 5
    const radius = at % 2 === 0 ? r : r * 0.45
    return [at === 0 ? "M" : "L", c.x + Math.cos(angle) * radius, c.y + Math.sin(angle) * radius]
  }),
  ["Z"]
]

/** A drop, point up, its round end `r` about a point. */
const drop = (c: Mark.Point, r: number): Segments => {
  const tip = { x: c.x, y: c.y + r * 2.3 }
  const k = r * KAPPA
  return [
    ["M", tip.x, tip.y],
    ["C", tip.x + r * 0.25, tip.y - r * 0.7, c.x + r, c.y + r * 0.75, c.x + r, c.y],
    ["C", c.x + r, c.y - k, c.x + k, c.y - r, c.x, c.y - r],
    ["C", c.x - k, c.y - r, c.x - r, c.y - k, c.x - r, c.y],
    ["C", c.x - r, c.y + r * 0.75, tip.x - r * 0.25, tip.y - r * 0.7, tip.x, tip.y],
    ["Z"]
  ]
}

/** A heart, its point at `c` and `s` across each way. */
const heart = (c: Mark.Point, s: number): Segments => {
  const at = (x: number, y: number): readonly [number, number] => [c.x + x * s, c.y + y * s]
  return [
    ["M", ...at(0, 0)],
    ["C", ...at(-0.25, 0.25), ...at(-1, 0.6), ...at(-1, 1.2)],
    ["C", ...at(-1, 1.6), ...at(-0.7, 1.8), ...at(-0.5, 1.8)],
    ["C", ...at(-0.25, 1.8), ...at(-0.05, 1.65), ...at(0, 1.4)],
    ["C", ...at(0.05, 1.65), ...at(0.25, 1.8), ...at(0.5, 1.8)],
    ["C", ...at(0.7, 1.8), ...at(1, 1.6), ...at(1, 1.2)],
    ["C", ...at(1, 0.6), ...at(0.25, 0.25), ...at(0, 0)],
    ["Z"]
  ]
}

/** A Z `w` wide and `h` tall about a point, its strokes `k` thick. */
const zee = (c: Mark.Point, w: number, h: number, k: number): Segments => {
  const [x0, x1, y0, y1] = [c.x - w / 2, c.x + w / 2, c.y - h / 2, c.y + h / 2]
  const lean = k * 1.4
  return [
    ["M", x0, y1],
    ["L", x1, y1],
    ["L", x1, y1 - k],
    ["L", x0 + lean, y0 + k],
    ["L", x1, y0 + k],
    ["L", x1, y0],
    ["L", x0, y0],
    ["L", x0, y0 + k],
    ["L", x1 - lean, y1 - k],
    ["L", x0, y1 - k],
    ["Z"]
  ]
}

/** One quarter of an anger mark: a curve from near the upright to near the level, bowed in toward the middle. */
const vein = (sx: number, sy: number, r: number, gap: number): ReadonlyArray<Mark.Point> =>
  Array.from({ length: 7 }, (_, at) => {
    const t = at / 6
    const [a, c, b] = [{ x: sx * gap, y: sy * r }, { x: sx * gap * 0.9, y: sy * gap * 0.9 }, { x: sx * r, y: sy * gap }]
    const s = 1 - t
    return { x: s * s * a.x + 2 * s * t * c.x + t * t * b.x, y: s * s * a.y + 2 * s * t * c.y + t * t * b.y }
  })

// ---------------------------------------------------------------------------------------------- the marks

/**
 * What `draw` and `drawAt` take beside the emote and its life's share: its length in seconds, which sets how fast it
 * wobbles, beats and orbits; its size, as a share of the character's; the side it goes on, where it isn't the side
 * the head turns away from; and the size of the picture it is drawn in, the character's when left out.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Options = Readonly<{
  dur?: number | undefined
  size?: number | undefined
  side?: 1 | -1 | undefined
  frame?: Readonly<{ width: number; height: number }> | undefined
}>

/** What a glyph draws with: its tones, how to put a local point on the picture, the time and the life. */
type Pen = Readonly<{
  kind: Kind
  style: Style.Style
  spot: Spot
  life: Life
  /** A local point, in units of the emote, y up, put on the picture about a base point, turned and grown by the life and by `own`. */
  at: (base: Mark.Point, own?: Readonly<{ scale?: number; turn?: number; shift?: Mark.Point }>) => (p: Mark.Point) => Mark.Point
}>

const markOf = (pen: Pen, part: string, segments: Segments, fill: string, shown = 1): Mark.Mark => ({
  id: `emote.${pen.kind}.${part}`,
  role: "emote",
  kind: pen.kind,
  of: ["emote", pen.kind],
  shape: { type: "path", segments },
  fill,
  stroke: pen.style.line,
  strokeWidth: pen.style.width * 0.85 * pen.spot.line,
  ...Style.effectsOf(pen.style),
  ...Style.shown(pen.life.shown * clamp(shown, 0, 1))
})

/** A point beside the head: `out` units toward the emote's side from the top corner and `up` units over the head's top. */
const besideHead = (spot: Spot, out: number, up: number, toTop = 0.3): Mark.Point => ({
  x: spot.corner.x + (spot.top.x - spot.corner.x) * toTop + spot.side * out * spot.size,
  y: Math.min(spot.top.y, spot.corner.y) - up * spot.size
})

const bang = (pen: Pen, part: string, base: Mark.Point, own: Readonly<{ scale?: number; shift?: Mark.Point }> = {}): ReadonlyArray<Mark.Mark> => {
  const place = pen.at(base, own)
  return [
    markOf(pen, `${part}.bar`, Shapes.mapped(wedge({ x: 0, y: 0.56 }, 0.08, { x: 0, y: 0.22 }, 0.042), place), pen.style.stamp),
    markOf(pen, `${part}.dot`, Shapes.mapped(Shapes.ellipse({ x: 0, y: 0.075 }, 0.062, 0.062), place), pen.style.stamp)
  ]
}

const HOOK: ReadonlyArray<Mark.Point> = [
  ...Array.from({ length: 9 }, (_, at) => {
    const angle = ((205 - (at * 255) / 8) * Math.PI) / 180
    return { x: 0.13 * Math.cos(angle), y: 0.46 + 0.13 * Math.sin(angle) }
  }),
  { x: 0.03, y: 0.3 },
  { x: 0, y: 0.235 }
]

const hook = (pen: Pen, part: string, base: Mark.Point, own: Readonly<{ scale?: number; shift?: Mark.Point }> = {}): ReadonlyArray<Mark.Mark> => {
  const place = pen.at(base, own)
  return [
    markOf(pen, `${part}.hook`, Shapes.mapped(ribbon(HOOK, 0.05), place), pen.style.ink),
    markOf(pen, `${part}.dot`, Shapes.mapped(Shapes.ellipse({ x: 0, y: 0.075 }, 0.06, 0.06), place), pen.style.ink)
  ]
}

const GLYPHS: Readonly<Record<Kind, (pen: Pen) => ReadonlyArray<Mark.Mark>>> = {
  exclaim: (pen) => bang(pen, "bang", besideHead(pen.spot, 0.12, 0.12)),
  question: (pen) => hook(pen, "hook", besideHead(pen.spot, 0.12, 0.12)),
  interrobang: (pen) => {
    const base = besideHead(pen.spot, 0.14, 0.12)
    // The ? comes a beat after the !.
    const late = backOut((pen.life.time - 0.07) / 0.16, 0.3)
    return [...bang(pen, "bang", base, { scale: 0.9, shift: { x: -0.13, y: 0 } }), ...hook(pen, "hook", base, { scale: 0.9 * clamp(late, 0, 2), shift: { x: 0.12, y: 0.02 } })]
  },
  sparkle: (pen) => {
    const base = besideHead(pen.spot, 0.06, 0.04, 0.15)
    const stars = [{ x: 0, y: 0.28, r: 0.19, delay: 0 }, { x: 0.25, y: 0.5, r: 0.12, delay: 0.08 }, { x: -0.18, y: 0.54, r: 0.085, delay: 0.15 }]
    return stars.map((each, at) => {
      const grown = backOut((pen.life.time - each.delay) / 0.2, 0.3)
      const twinkle = 0.78 + 0.22 * Math.cos(TAU * 1.7 * pen.life.time + at * 2.1)
      const place = pen.at(base, { scale: clamp(grown, 0, 2) * twinkle, turn: 0.4 * pen.life.time * (at % 2 === 0 ? 1 : -1), shift: { x: each.x, y: each.y } })
      return markOf(pen, `star.${at}`, Shapes.mapped(sparkle({ x: 0, y: 0 }, each.r), place), pen.style.eye)
    })
  },
  sweat: (pen) => {
    // Beside the head, below its top corner, leaning out, sliding down as it holds.
    const base = { x: pen.spot.corner.x + pen.spot.side * 0.16 * pen.spot.size, y: pen.spot.corner.y + 0.1 * pen.spot.size }
    const slide = 0.12 * Math.pow(Math.min(1, pen.life.time / 1.4), 1.6)
    return [
      markOf(pen, "drop", Shapes.mapped(drop({ x: 0, y: 0.1 - slide }, 0.09), pen.at(base, { turn: -pen.spot.side * 0.35 })), pen.style.paper),
      markOf(pen, "drip", Shapes.mapped(drop({ x: 0, y: 0 }, 0.045), pen.at(base, { turn: -pen.spot.side * 0.35, shift: { x: pen.spot.side * 0.11, y: 0.2 - slide * 0.6 } })), pen.style.paper)
    ]
  },
  zzz: (pen) => {
    // A Z rises from the head every 0.55 seconds, drifting toward the emote's side and growing, and fades at the top.
    const base = besideHead(pen.spot, 0.02, 0.05, 0.55)
    return [0, 1, 2].map((slot) => {
      const born = Math.floor((pen.life.time - slot * 0.55) / 1.65) * 1.65 + slot * 0.55
      const age = pen.life.time - born
      const k = clamp(age / 1.5, 0, 1)
      const alive = age >= 0 && age < 1.5 && born >= 0 ? Math.min(1, age / 0.15) * (1 - smooth((age - 1.1) / 0.4)) : 0
      const place = pen.at(base, {
        scale: 0.55 + 0.6 * k,
        turn: pen.spot.side * -0.15,
        shift: { x: pen.spot.side * (0.1 + 0.45 * k) + 0.05 * Math.sin(TAU * 0.9 * age), y: 0.12 + 0.7 * k }
      })
      return markOf(pen, `z.${slot}`, Shapes.mapped(zee({ x: 0, y: 0 }, 0.2, 0.2, 0.055), place), pen.style.ink, alive)
    })
  },
  dizzy: (pen) => {
    // Three stars round an ellipse over the head, those at the back smaller and fainter.
    const base = { x: pen.spot.top.x, y: pen.spot.top.y - 0.16 * pen.spot.size }
    return [0, 1, 2].map((at) => {
      const angle = (TAU * pen.life.time) / 0.9 + (at * TAU) / 3
      const depth = Math.sin(angle)
      const place = pen.at(base, { scale: 1 + 0.25 * depth, shift: { x: 0.48 * Math.cos(angle), y: -0.12 * depth } })
      return markOf(pen, `star.${at}`, Shapes.mapped(star({ x: 0, y: 0 }, 0.1), place), pen.style.top, 0.7 + 0.3 * depth)
    })
  },
  heart: (pen) => {
    // A heartbeat, twice in each 0.9 seconds.
    const phase = pen.life.time % 0.9
    const beat = Math.exp(-Math.pow(phase / 0.06, 2)) + 0.6 * Math.exp(-Math.pow((phase - 0.2) / 0.06, 2))
    const place = pen.at(besideHead(pen.spot, 0.12, 0.1), { scale: 1 + 0.14 * beat })
    return [markOf(pen, "heart", Shapes.mapped(heart({ x: 0, y: 0.04 }, 0.17), place), pen.style.stamp)]
  },
  anger: (pen) => {
    // At the top corner, throbbing.
    const throb = 1 + 0.12 * Math.max(0, Math.sin(TAU * 2.4 * pen.life.time))
    const place = pen.at({ x: pen.spot.corner.x + pen.spot.side * 0.12 * pen.spot.size, y: pen.spot.corner.y - 0.2 * pen.spot.size }, { scale: throb })
    return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([sx, sy], at) =>
      markOf(pen, `vein.${at}`, Shapes.mapped(ribbon(vein(sx, sy, 0.17, 0.055), 0.03), place), pen.style.stamp)
    )
  }
}

/**
 * An emote at a share `p` of its life, in a style, at a spot in any frame: the marks of a picture the frame's size,
 * the character's when no frame is given. Nothing is drawn at 0 and at 1, and before and after them.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const drawAt = (kind: Kind, style: Style.Style | string, p: number, spot: Spot, options: Options = {}): Mark.Picture => {
  const frame = options.frame ?? { width: Layout.PICTURE.width, height: Layout.PICTURE.height }
  const life = lifeOf(kind, p, options.dur)
  if (life.shown <= 0 && life.scale <= 0) return { width: frame.width, height: frame.height, marks: [] }
  const chosen = typeof style === "string" ? Styles.styleOf(style) : style
  // An emote is drawn big, as a comic draws one: half again a unit of the character for a size of 1.
  const size = spot.size * (options.size ?? 1) * 1.5
  const tilt = spot.side * (kind === "sweat" || kind === "dizzy" || kind === "zzz" ? 0 : 0.18)
  const at: Pen["at"] = (base, own = {}) => {
    const scale = life.scale * (own.scale ?? 1) * size
    // A positive angle turns a glyph to the left, so one on the right leans out to the right.
    const angle = -tilt + life.turn + (own.turn ?? 0)
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const shift = own.shift ?? { x: 0, y: 0 }
    const lifted = { x: base.x, y: base.y - life.rise * size }
    return (p) => {
      // The shift is in units of the emote at its own size, so a glyph keeps its place in the group as it grows.
      const x = p.x * scale + shift.x * life.scale * size
      const y = p.y * scale + shift.y * life.scale * size
      return { x: lifted.x + x * c - y * s, y: lifted.y - (x * s + y * c) }
    }
  }
  const marks = GLYPHS[kind]({ kind, style: chosen, spot: { ...spot, size }, life, at })
  return { width: frame.width, height: frame.height, marks }
}

/**
 * An emote over a state's character at a share `p` of its life, in its style, in its picture's frame: draw it over
 * `draw(state)`, or put the two together with `over`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const draw = (kind: Kind, state: State, p: number, options: Options = {}): Mark.Picture =>
  drawAt(kind, Styles.styleOf(state.style), p, spotOf(state.model, options.side), options)

/**
 * A picture with emotes drawn over it, their marks after its own.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const over = (picture: Mark.Picture, ...emotes: ReadonlyArray<Mark.Picture>): Mark.Picture =>
  emotes.length === 0 ? picture : { ...picture, marks: [...picture.marks, ...emotes.flatMap((emote) => emote.marks)] }

/**
 * A state drawn with an emote over it, at a share `p` of the emote's life.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const drawWith = (state: State, kind: Kind, p: number, options: Options = {}): Mark.Picture => over(drawCharacter(state), draw(kind, state, p, options))
