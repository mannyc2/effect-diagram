/**
 * How a part moves while the drawing holds still, as its rule's `move` says: a pulse, a scale about its middle; a sway,
 * side to side; a boil, each point of a line set off a little, drawn anew a few times a second, as a hand-drawn line
 * boils. Each is a function of the time alone, so a frame is the same however it is reached, and each is weighted, so
 * a move fades in and out as a change brings it or takes it away.
 *
 * @since 0.1.0
 */
import type * as Channel from "../../model/Channel.ts"
import * as Mark from "../../model/Mark.ts"

/**
 * How a part moves.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Move = NonNullable<Channel.Motion["move"]>

/**
 * A pulse: how much bigger and smaller the part is drawn, as a share of its size, and how long one beat is, in
 * milliseconds.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const PULSE = { by: 0.05, period: 1200 } as const

/**
 * A sway: how far the part goes each way, in pixels, and how long it takes to go there and back.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const SWAY = { by: 3, period: 1600 } as const

/**
 * A boil: how far each point is set off at the most, in pixels, and how many times a second it is drawn anew.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const BOIL = { by: 0.8, rate: 8 } as const

const wave = (ms: number, period: number): number => Math.sin((2 * Math.PI * ms) / period)

/** A number from 0 to 1 for a mark, a step and a point, the same each time: FNV-1a over the three. */
const hash = (id: string, step: number, point: number): number => {
  let out = 2166136261
  for (const char of `${id}\u0000${step}\u0000${point}`) out = Math.imul(out ^ (char.codePointAt(0) ?? 0), 16777619)
  return (out >>> 0) / 4294967296
}

/** A path's points each set off by an offset of their own, a line's ends and turns alike. */
const boiled = (segments: ReadonlyArray<Mark.Segment>, off: (point: number) => number): ReadonlyArray<Mark.Segment> => {
  let point = 0
  const at = (x: number, y: number): readonly [number, number] => {
    point += 1
    return [x + off(2 * point), y + off(2 * point + 1)]
  }
  return segments.map((segment): Mark.Segment => {
    if (segment[0] === "Z") return segment
    if (segment[0] === "C") return ["C", ...at(segment[1], segment[2]), ...at(segment[3], segment[4]), ...at(segment[5], segment[6])]
    return [segment[0], ...at(segment[1], segment[2])]
  })
}

const one = (mark: Mark.Mark, move: Move, weight: number, ms: number): Mark.Mark => {
  if (move === "pulse") {
    const by = 1 + PULSE.by * weight * wave(ms, PULSE.period)
    if (Math.abs(by - 1) < 1e-12) return mark
    if (mark.scale !== undefined) return { ...mark, scale: { ...mark.scale, by: mark.scale.by * by } }
    const box = Mark.bounds(mark)
    return { ...mark, scale: { by, x: box.x + box.width / 2, y: box.y + box.height / 2 } }
  }
  if (move === "sway") {
    const dx = SWAY.by * weight * wave(ms, SWAY.period)
    return Math.abs(dx) < 1e-12 ? mark : Mark.move(mark, dx, 0)
  }
  const step = Math.floor((ms * BOIL.rate) / 1000)
  const off = (point: number) => BOIL.by * weight * (2 * hash(mark.id, step, point) - 1)
  return mark.shape.type === "path" ? { ...mark, shape: { ...mark.shape, segments: boiled(mark.shape.segments, off) } } : Mark.move(mark, off(0), off(1))
}

/**
 * The mark at a time as its moves move it, each by its weight, from 0, which leaves it as it is, to 1.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const moved = (mark: Mark.Mark, moves: ReadonlyArray<readonly [Move, number]>, ms: number): Mark.Mark =>
  moves.reduce((at, [move, weight]) => (weight <= 0 ? at : one(at, move, Math.min(1, weight), ms)), mark)
