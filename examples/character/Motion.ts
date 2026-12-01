/**
 * The character in time, for a studio that draws a video frame by frame. Every function here is pure: the same model
 * and the same time give the same model back, with no clock or state, so a capture can seek to any frame and draw it
 * alone. A frame is a model the cues put in a pose, then `talk` with the voice's loudness, then `idle` at its time:
 * the two touch different numbers, so the order doesn't matter.
 *
 * - `idle` is a living rest: a slow breath, a blink every three seconds or so, and a flap the pose swings rocking, as
 *   `swing` rocks it, so a held wave waves.
 * - `talk` opens the mouth with the voice, so a narration's loudness drives the lips.
 * - `mix` blends two models number by number, and `between` two states' drawings, across a style or a recast too.
 * - `reach` grows a hand and floats it to a point of the picture, and `lookAt` turns the eyes to one.
 *
 * @since 0.1.0
 */
import { Number as Num } from "effect"
import { Drag } from "../../src/drag/index.ts"
import { Mark, Motion as Tween, Picture } from "../../src/index.ts"
import * as Cast from "./Cast.ts"
import { draw, type State } from "./Draw.ts"
import * as Layout from "./Layout.ts"
import * as Rig from "./Rig.ts"

const TAU = Math.PI * 2

export const clamp = (value: number, min: number, max: number): number => Num.clamp(value, { minimum: min, maximum: max })

/** A number held to its row's range. */
const held = (key: string, value: number): number => {
  const row = Rig.rowOf(key)
  return row === undefined || ("kind" in row && row.kind === "choice") ? value : clamp(value, row.min, row.max)
}

/** A share from 0 to 1 eased in and out, flat at both ends. */
export const smooth = (x: number): number => {
  const s = clamp(x, 0, 1)
  return s * s * (3 - 2 * s)
}

/** How far from one number to another at a share. */
export const lerp = (a: number, b: number, p: number): number => a + (b - a) * p

/** A number from 0 up to 1 for each whole number and seed, the same every time: what spaces the blinks. */
const hash = (k: number, seed: number): number => {
  let h = Math.imul(k | 0, 0x9e3779b1) ^ Math.imul((seed | 0) + 0x632be5ab, 0x85ebca77)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// ---------------------------------------------------------------------------------------------- idle

/**
 * How the character blinks, in seconds. Time is cut into slots `every` long, and one blink starts in each, somewhere
 * in the middle `spread` of it, so two blinks are 2.2 to 4.6 seconds apart. Now and then, at a share of `twice`, a
 * second blink follows `gap` after the first. A blink is `length` long: the lids come down, hold shut for a quarter
 * of it, so a frame at 30 a second always sees them shut, and go up a little slower.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const BLINK = { every: 3.4, spread: 1.2, length: 0.15, twice: 0.18, gap: 0.32 } as const

/**
 * How the character breathes and its hands sway: the breath's period in seconds, how far it stretches the box, as a
 * share of its squash, and nods it, and how far the hands float, in units of the character's size, and turn.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const BREATH = { period: 3.8, squash: 0.018, nod: 0.012, sway: 0.035, drift: 0.02, turn: 0.05 } as const

/**
 * How a mood blinks: `BLINK`'s numbers, with how far through a blink the lids are down, `down`, and when they start
 * up again, `up`, as shares of its length.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Blink = Readonly<{ every: number; spread: number; length: number; twice: number; gap: number; down?: number | undefined; up?: number | undefined }>

const blinksIn = (slot: number, seed: number, blink: Blink = BLINK): ReadonlyArray<number> => {
  const start = slot * blink.every + (blink.every - blink.spread) / 2 + hash(slot, seed) * blink.spread
  return hash(slot, seed + 7919) < blink.twice ? [start, start + blink.gap] : [start]
}

/**
 * The times blinks start, from one time up to another, for a seed.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const blinks = (from: number, to: number, seed = 0, blink: Blink = BLINK): ReadonlyArray<number> => {
  const out: Array<number> = []
  for (let slot = Math.floor(from / blink.every); slot * blink.every < to; slot++) {
    for (const start of blinksIn(slot, seed, blink)) if (start >= from && start < to) out.push(start)
  }
  return out
}

/**
 * How shut the lids are at a time, from 0, open, to 1, shut.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const lidAt = (t: number, seed = 0, blink: Blink = BLINK): number => {
  const [down, up] = [blink.down ?? 0.3, blink.up ?? 0.55]
  let lid = 0
  // A blink may start in the slot before and still be shut, when the slots are short and the blinks long.
  const slot = Math.floor(t / blink.every)
  for (const start of [...blinksIn(slot - 1, seed, blink), ...blinksIn(slot, seed, blink)]) {
    const u = (t - start) / blink.length
    if (u <= 0 || u >= 1) continue
    lid = Math.max(lid, u < down ? smooth(u / down) : u < up ? 1 : 1 - smooth((u - up) / (1 - up)))
  }
  return lid
}

/**
 * A mood a character idles in: `calm`, breathing and blinking; `eager`, bouncing on the spot, its eyes wide; `bored`,
 * swaying slowly under half-shut lids, with a sigh now and then; `tired`, drooping, blinking slowly, and now and then
 * nodding off and snapping back; `nervous`, jittering and glancing side to side, its brows worried and its teeth
 * clenched.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Mood = "calm" | "eager" | "bored" | "tired" | "nervous"

/**
 * The moods, calm first.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const MOODS: ReadonlyArray<Mood> = ["calm", "eager", "bored", "tired", "nervous"]

/**
 * How each mood blinks: a nervous character blinks often and quickly, a tired one slowly, its lids held shut longer.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const MOOD_BLINKS: Readonly<Record<Mood, Blink>> = {
  calm: BLINK,
  eager: { ...BLINK, every: 2.8 },
  bored: { ...BLINK, every: 4.2, length: 0.24, down: 0.35, up: 0.62 },
  tired: { every: 2.6, spread: 1, length: 0.6, twice: 0.12, gap: 0.8, down: 0.35, up: 0.72 },
  nervous: { every: 1.7, spread: 0.9, length: 0.12, twice: 0.35, gap: 0.22 }
}

/**
 * How each mood breathes: its breath's period in seconds, and how deep, as a share of `BREATH`'s.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const MOOD_BREATHS: Readonly<Record<Mood, Readonly<{ period: number; depth: number }>>> = {
  calm: { period: BREATH.period, depth: 1 },
  eager: { period: 2.4, depth: 1.1 },
  bored: { period: 5, depth: 1.2 },
  tired: { period: 4.8, depth: 1.6 },
  nervous: { period: 1.7, depth: 0.6 }
}

/**
 * How a flap swings, as a wave or a clap rocks it: `rate` times a second, both flaps together, so a clap's meet.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const SWING = { rate: 1.6 } as const

/**
 * The model's flaps rocking at a time: each swung either side of the angle its pose holds it at, by its own
 * `flaps.*.swing`, held to its range, so a flap that swings past shut stays shut for a moment, as a clap's slap does.
 * A seed shifts when the swing starts, as `idle`'s does; `amount` scales it, 1 when left out. A pose that swings
 * nothing gives the model back, and the same model and time always give the same frame.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const swing = (model: Rig.Model, t: number, options: Readonly<{ seed?: number | undefined; amount?: number | undefined }> = {}): Rig.Model => {
  const amount = options.amount ?? 1
  const { left, right } = model.flaps
  if (amount === 0 || (left.swing === 0 && right.swing === 0)) return model
  const rock = amount * Math.sin(TAU * SWING.rate * t + hash(-5, options.seed ?? 0) * TAU)
  return {
    ...model,
    flaps: {
      left: { ...left, open: held("flaps.left.open", left.open + left.swing * rock) },
      right: { ...right, open: held("flaps.right.open", right.open + right.swing * rock) }
    }
  }
}

/**
 * What `idle` takes beside the model and the time: a seed, so two characters side by side don't blink or breathe as
 * one; how much they breathe and sway, swing their flaps and show their mood, 1 as `BREATH`, the pose and the mood
 * give it and 0 for not at all; whether they blink; and their mood, calm when left out.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Idle = Readonly<{ seed?: number | undefined; amount?: number | undefined; blink?: boolean | undefined; mood?: Mood | undefined }>

/**
 * The model alive at a time: breathing, blinking, a flap its pose swings rocking as `swing` rocks it, and a hand it
 * has grown swaying a little, over whatever pose it is in, and acting its mood. Each number stays in its range, and
 * the same model and time always give the same frame. An eager
 * character's bounces lift it by `body.hop`: place it by `Layout.groundAt` to see them, as `Layout.footAt` keeps its
 * foot on the floor.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const idle = (model: Rig.Model, t: number, options: Idle = {}): Rig.Model => {
  const seed = options.seed ?? 0
  const amount = options.amount ?? 1
  const mood = options.mood ?? "calm"
  const breathing = MOOD_BREATHS[mood]
  const pace = BREATH.period / breathing.period
  const deep = amount * breathing.depth
  const phase = hash(-1, seed) * TAU
  const breath = Math.sin((TAU * t) / breathing.period + phase)
  const sway = (side: "left" | "right", hand: Rig.Model["hands"]["left"]): Rig.Model["hands"]["left"] => {
    const own = side === "left" ? -1 : 1
    return {
      ...hand,
      x: held(`hands.${side}.x`, hand.x + deep * BREATH.drift * Math.sin((TAU * t * pace) / 4.3 + phase + own * 0.4)),
      y: held(`hands.${side}.y`, hand.y + deep * BREATH.sway * Math.sin((TAU * t * pace) / 2.9 + phase + own * 1.3)),
      turn: held(`hands.${side}.turn`, hand.turn + deep * BREATH.turn * Math.sin((TAU * t * pace) / 3.3 + phase + own))
    }
  }
  const lid = options.blink === false ? model.eyes.lid : Math.max(model.eyes.lid, lidAt(t, seed, MOOD_BLINKS[mood]))
  const swung = swing(model, t, { seed, amount })
  const alive: Rig.Model = {
    ...swung,
    body: {
      ...model.body,
      squash: held("body.squash", model.body.squash * (1 + deep * BREATH.squash * breath)),
      nod: held("body.nod", model.body.nod + deep * BREATH.nod * breath)
    },
    eyes: { ...model.eyes, lid },
    hands: { ...model.hands, left: sway("left", model.hands.left), right: sway("right", model.hands.right) }
  }
  return mood === "calm" || amount === 0 ? alive : ACTING[mood](alive, t, seed, amount)
}

/** Numbers of a model changed, each held to its range: by key, a function of the number it was. */
const edit = (model: Rig.Model, changes: Readonly<Record<string, (value: number) => number>>): Rig.Model =>
  Object.entries(changes).reduce((out, [key, change]) => {
    const path = Rig.pathOf(key)
    return Drag.setAt(out, path, held(key, change(numberAt(out, path))))
  }, model)

/** A wobble from -1 to 1 that never repeats, the same at the same time: three sines at frequencies with no common beat. */
const jitter = (t: number, seed: number, rate: number): number =>
  0.5 * Math.sin(TAU * rate * t + hash(1, seed) * TAU) + 0.3 * Math.sin(TAU * rate * 1.618 * t + hash(2, seed) * TAU) + 0.2 * Math.sin(TAU * rate * 0.627 * t + hash(3, seed) * TAU)

/**
 * The times of a mood's now-and-then moments, a sigh or a nod off: one in each slot `every` seconds long, somewhere
 * after its first `from` seconds and `spread` seconds into it.
 */
const momentAt = (t: number, seed: number, every: number, from: number, spread: number): number => {
  const slot = Math.floor(t / every)
  return slot * every + from + hash(slot, seed) * spread
}

/** How far a bump of `length` seconds starting at `start` is at t: up in its first `rise` share, held, and down in its last `fall` share. */
const bump = (t: number, start: number, length: number, rise: number, fall: number): number => {
  const u = (t - start) / length
  if (u <= 0 || u >= 1) return 0
  return smooth(u / rise) * (1 - smooth((u - (1 - fall)) / fall))
}

/**
 * How long a bored character's sigh is and how often one comes, in seconds; and a tired one's nod off, the snap back
 * after it, and how often.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const MOMENTS = { sigh: 2, sighEvery: 8.5, nod: 1.3, snap: 0.18, nodEvery: 7 } as const

const ACTING: Readonly<Record<Exclude<Mood, "calm">, (model: Rig.Model, t: number, seed: number, a: number) => Rig.Model>> = {
  eager: (model, t, seed, a) => {
    // Bouncing on the spot twice a second: up in a parabola, squashed at each touch.
    const phase = (t * 2.2 + hash(-2, seed)) % 1
    const air = 4 * phase * (1 - phase)
    const touch = Math.exp(-Math.pow(Math.min(phase, 1 - phase) / 0.07, 2))
    return edit(model, {
      "body.hop": (v) => v + a * 0.045 * air,
      "body.squash": (v) => v * (1 - a * 0.07 * touch + a * 0.02 * air),
      "body.nod": (v) => v - 0.04 * a,
      "eyes.left.open": (v) => v * (1 + 0.12 * a),
      "eyes.right.open": (v) => v * (1 + 0.12 * a),
      "brows.left.raise": (v) => v + 0.35 * a,
      "brows.right.raise": (v) => v + 0.35 * a,
      "mouth.smile": (v) => v + 0.2 * a,
      "hands.left.y": (v) => v + a * (0.1 + 0.06 * air),
      "hands.right.y": (v) => v + a * (0.1 + 0.06 * air),
      "hands.left.curl": (v) => v * (1 - 0.5 * a),
      "hands.right.curl": (v) => v * (1 - 0.5 * a)
    })
  },
  bored: (model, t, seed, a) => {
    const phase = hash(-3, seed) * TAU
    const start = momentAt(t, seed + 101, MOMENTS.sighEvery, 1.5, 4)
    const breathIn = bump(t, start, MOMENTS.sigh, 0.3, 0.55)
    const breathOut = bump(t, start + 0.3 * MOMENTS.sigh, 0.7 * MOMENTS.sigh, 0.25, 0.55)
    return edit(model, {
      "body.lean": (v) => v + a * 0.045 * Math.sin((TAU * t) / 6.5 + phase),
      "body.turn": (v) => v + a * 0.08 * Math.sin((TAU * t) / 9.7 + phase),
      "body.squash": (v) => v * (1 + a * (0.05 * breathIn - 0.07 * breathOut)),
      "body.nod": (v) => v + a * (-0.06 * breathIn + 0.1 * breathOut),
      "eyes.left.open": (v) => v * (1 - 0.42 * a) * (1 + 0.15 * a * breathIn - 0.3 * a * breathOut),
      "eyes.right.open": (v) => v * (1 - 0.42 * a) * (1 + 0.15 * a * breathIn - 0.3 * a * breathOut),
      "eyes.gazeX": (v) => v + a * 0.45 * Math.sin((TAU * t) / 11 + phase),
      "eyes.gazeY": (v) => v - 0.2 * a,
      "brows.left.raise": (v) => v + a * (-0.25 + 0.3 * breathIn),
      "brows.right.raise": (v) => v + a * (-0.25 + 0.3 * breathIn),
      "mouth.smile": (v) => v * (1 - 0.7 * a) - 0.08 * a,
      "mouth.open": (v) => v + 0.3 * a * breathOut,
      "mouth.round": (v) => v + 0.6 * a * breathOut,
      "hands.left.y": (v) => v - a * (0.07 + 0.08 * breathOut),
      "hands.right.y": (v) => v - a * (0.07 + 0.08 * breathOut)
    })
  },
  tired: (model, t, seed, a) => {
    // Now and then it nods off, slowly, and snaps back awake, its eyes wide for a moment.
    const start = momentAt(t, seed + 211, MOMENTS.nodEvery, 1, 3.5)
    const since = t - start
    const drift = since <= 0 ? 0 : since < MOMENTS.nod ? smooth(since / MOMENTS.nod) : 1 - smooth((since - MOMENTS.nod) / MOMENTS.snap)
    const awake = since > MOMENTS.nod + MOMENTS.snap ? Math.exp(-(since - MOMENTS.nod - MOMENTS.snap) / 0.25) : 0
    return edit(model, {
      "body.nod": (v) => v + a * (0.12 + 0.14 * drift),
      "body.squash": (v) => v * (1 - 0.05 * a),
      "body.lean": (v) => v + a * 0.02 * Math.sin((TAU * t) / 7.3 + hash(-4, seed) * TAU),
      "eyes.left.open": (v) => v * (1 - 0.5 * a) * (1 - 0.6 * a * drift) * (1 + 0.6 * a * awake),
      "eyes.right.open": (v) => v * (1 - 0.5 * a) * (1 - 0.6 * a * drift) * (1 + 0.6 * a * awake),
      "eyes.gazeY": (v) => v - 0.3 * a,
      "brows.angle": (v) => v + 0.3 * a,
      "brows.left.raise": (v) => v + a * (-0.2 + 0.5 * awake),
      "brows.right.raise": (v) => v + a * (-0.2 + 0.5 * awake),
      "mouth.smile": (v) => v * (1 - 0.8 * a) - 0.1 * a,
      "mouth.open": (v) => v + 0.08 * a,
      "hands.left.y": (v) => v - a * (0.12 + 0.06 * drift),
      "hands.right.y": (v) => v - a * (0.12 + 0.06 * drift),
      "hands.left.curl": (v) => v + (0.6 - v) * a,
      "hands.right.curl": (v) => v + (0.6 - v) * a
    })
  },
  nervous: (model, t, seed, a) => {
    // A glance every 0.85 seconds or so, to one side and then the other, each in a 70 ms dart.
    const slot = Math.floor(t / 0.85)
    const lookOf = (k: number): number => (k % 2 === 0 ? -1 : 1) * (0.35 + 0.5 * hash(k, seed + 37))
    const glance = lookOf(slot - 1) + (lookOf(slot) - lookOf(slot - 1)) * smooth((t - slot * 0.85) / 0.07)
    return edit(model, {
      "body.lean": (v) => v + a * 0.012 * jitter(t, seed, 11),
      "body.squash": (v) => v * (1 + 0.006 * a * jitter(t, seed + 5, 13)),
      "eyes.gazeX": (v) => v + (glance - v) * a,
      "eyes.gazeY": (v) => v + 0.1 * a,
      "eyes.left.open": (v) => v * (1 + 0.06 * a),
      "eyes.right.open": (v) => v * (1 + 0.06 * a),
      "brows.angle": (v) => v + 0.55 * a,
      "brows.left.raise": (v) => v + 0.2 * a,
      "brows.right.raise": (v) => v + 0.2 * a,
      // A tight grin over clenched teeth.
      "mouth.smile": (v) => v * (1 - 0.6 * a) - 0.05 * a,
      "mouth.open": (v) => Math.max(v, 0.32 * a),
      "mouth.wide": (v) => v + 0.6 * a,
      "mouth.teeth": (v) => v + 0.9 * a,
      "hands.left.x": (v) => v - 0.08 * a + a * 0.015 * jitter(t, seed + 7, 12),
      "hands.right.x": (v) => v - 0.08 * a + a * 0.015 * jitter(t, seed + 9, 12),
      "hands.left.y": (v) => v + 0.05 * a + a * 0.015 * jitter(t, seed + 11, 14),
      "hands.right.y": (v) => v + 0.05 * a + a * 0.015 * jitter(t, seed + 13, 14),
      "hands.left.turn": (v) => v + 0.15 * a * Math.sin(TAU * 1.7 * t),
      "hands.right.turn": (v) => v - 0.15 * a * Math.sin(TAU * 1.7 * t + 1)
    })
  }
}

// ---------------------------------------------------------------------------------------------- talk

/**
 * How talking moves the mouth: at full voice it opens the whole way from where the pose has it, and rounds `round`
 * of the way; a quiet voice opens it more than its share, by the power `curve`, so soft syllables still show.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const TALK = { curve: 0.7, round: 0.3 } as const

/**
 * The model speaking at a loudness from 0, silent, to 1, its loudest: the mouth opened from where the pose has it,
 * and rounded a little, its smile kept, so a narration's loudness frame by frame moves the lips. Silent, the model is
 * as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const talk = (model: Rig.Model, loudness: number): Rig.Model => {
  const voice = clamp(Number.isFinite(loudness) ? loudness : 0, 0, 1)
  if (voice === 0) return model
  const { open, round } = model.mouth
  return { ...model, mouth: { ...model.mouth, open: open + (1 - open) * Math.pow(voice, TALK.curve), round: round + (1 - round) * TALK.round * voice } }
}

/**
 * A voice's loudness at a time, from an envelope of one loudness a frame at `fps` frames a second, as a timeline
 * gives it: the two frames around the time blended, and 0 before the first and after the last.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const loudnessAt = (envelope: ReadonlyArray<number>, fps: number, t: number): number => {
  const at = t * fps
  const frame = Math.floor(at)
  if (!Number.isFinite(at) || frame < 0 || frame >= envelope.length) return 0
  const [here = 0, next = 0] = [envelope[frame], envelope[frame + 1]]
  return here + (next - here) * (at - frame)
}

// ---------------------------------------------------------------------------------------------- between

const NUMBERS: ReadonlyArray<Readonly<{ key: string; path: ReadonlyArray<string> }>> = [...Rig.DESIGN, ...Rig.POSE]
  .filter((row) => !("kind" in row && row.kind === "choice"))
  .map((row) => ({ key: row.key, path: Rig.pathOf(row.key) }))

const numberAt = (model: Rig.Model, path: ReadonlyArray<string>): number => {
  const value = Drag.getAt(model, path)
  return typeof value === "number" ? value : 0
}

/**
 * Two models part of the way from one to the other: every number blended and held to its range, and the words, the
 * name, the cast and the postage, from the nearer. A share past 1 or under 0, as an easing that overshoots gives, goes
 * on past the end.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const mix = (a: Rig.Model, b: Rig.Model, p: number): Rig.Model => (p === 0 ? a : p === 1 ? b : mixBy(a, b, p, () => p))

/** Two models blended, each number by its own share, held to its range, and the words from the nearer by `p`. */
const mixBy = (a: Rig.Model, b: Rig.Model, p: number, share: (key: string) => number): Rig.Model => {
  const nearA = p < 0.5
  let out = nearA ? a : b
  for (const { key, path } of NUMBERS) {
    const [from, to] = [numberAt(a, path), numberAt(b, path)]
    const k = share(key)
    // Where the number is already the one the share gives, the model it came from keeps it.
    if (from === to || (nearA && k === 0) || (!nearA && k === 1)) continue
    out = Drag.setAt(out, path, held(key, from + (to - from) * k))
  }
  return out
}

/**
 * How a change eases: one of the library's easings, by name or as a curve, or a function from a share of the time to
 * a share of the way.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Ease = Tween.Easing | ((p: number) => number)

/**
 * Easing in and out, as a pose change on a stage takes: a cubic Bézier, slow at both ends.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const IN_OUT: Tween.Easing = { kind: "bezier", x1: 0.45, y1: 0, x2: 0.55, y2: 1 }

/**
 * A share of the time, eased.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const eased = (ease: Ease, p: number): number => (typeof ease === "function" ? ease(p) : Tween.ease(ease, p))

const kindOf = (model: Rig.Model, kind: Rig.Model["postage"]["kind"]): Rig.Model =>
  model.postage.kind === kind ? model : { ...model, postage: { ...model.postage, kind } }

/**
 * Two states' drawings part of the way from one to the other, at a share `p` of the time, eased. The box moves as its
 * numbers do, blended by `mix`, so it turns as a box turns. Where the states differ in what no number says, a style
 * or the postage a recast changes, the blended model is drawn in each and the two pictures blended with
 * `Picture.blend`: the tones mix, and a label fades out as a stamp fades in. At 0 it is the first state's drawing and
 * at 1 the second's.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const between = (a: State, b: State, p: number, ease: Ease = IN_OUT): Mark.Picture => {
  if (p <= 0) return draw(a)
  if (p >= 1) return draw(b)
  const e = eased(ease, p)
  return across(a, b, mix(a.model, b.model, e), e)
}

/**
 * A blended model drawn between two states: once where they share a style, a look and a postage, and otherwise in
 * each one's, the two pictures blended by `weight`.
 */
const across = (a: State, b: State, model: Rig.Model, weight: number): Mark.Picture => {
  if (a.style === b.style && a.look === b.look && a.model.postage.kind === b.model.postage.kind) return draw({ ...a, model })
  const w = clamp(weight, 0, 1)
  return Picture.blend([draw({ ...a, model: kindOf(model, a.model.postage.kind) }), draw({ ...b, model: kindOf(model, b.model.postage.kind) })], [1 - w, w])
}

/**
 * How far a back-out easing is at a share of the time, overshooting by `overshoot` of the way before it settles at 1:
 * 1 + c₃ (x − 1)³ + c₁ (x − 1)², whose peak is 4 c₁³ / 27 (c₁ + 1)² past 1, so c₁ is found from the overshoot.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const backOut = (x: number, overshoot = 0.1): number => {
  const s = clamp(x, 0, 1)
  if (overshoot <= 0) return 1 - Math.pow(1 - s, 3)
  let [low, high] = [0, 20]
  for (let step = 0; step < 40; step++) {
    const c = (low + high) / 2
    if ((4 * c * c * c) / (27 * (c + 1) * (c + 1)) < overshoot) low = c
    else high = c
  }
  const c1 = (low + high) / 2
  const y = s - 1
  return 1 + (c1 + 1) * y * y * y + c1 * y * y
}

/**
 * What `lagged` takes: how late the flaps, and a hand a page has grown, start, as a share of the change's time; how far
 * past their pose they swing before they settle, as a share of the way; and how the body eases.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Lag = Readonly<{ hands?: number | undefined; overshoot?: number | undefined; ease?: Ease | undefined }>

/**
 * Two models part of the way from one to the other, the flaps following through: every flap number, and every hand
 * number, starts `hands` of the time late and swings `overshoot` past its pose before it settles, so the flaps arrive
 * a beat after the body, as a pose is acted rather than morphed. At 0 and 1 the models themselves.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lag = (a: Rig.Model, b: Rig.Model, p: number, options: Lag = {}): Rig.Model => {
  if (p <= 0) return a
  if (p >= 1) return b
  const late = clamp(options.hands ?? 0.12, 0, 0.9)
  const body = eased(options.ease ?? IN_OUT, p)
  const after = backOut((p - late) / (1 - late), options.overshoot ?? 0.08)
  return mixBy(a, b, body, (key) => (key.startsWith("flaps.") || key.startsWith("hands.") ? after : body))
}

/**
 * Two states' drawings part of the way from one to the other, as `between` draws them, with the flaps following
 * through as `lag` moves them. At 0 and 1 the states' own drawings.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lagged = (a: State, b: State, p: number, options: Lag = {}): Mark.Picture => {
  if (p <= 0) return draw(a)
  if (p >= 1) return draw(b)
  return across(a, b, lag(a.model, b.model, p, options), eased(options.ease ?? IN_OUT, p))
}

// ---------------------------------------------------------------------------------------------- reach and look

/**
 * What `reach` takes beside the hand and the point: how far of the way there the hand is, from 0 to 1, and how tight
 * it grips, from 0, open, to 1, closed round what it holds.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reach = Readonly<{ amount?: number | undefined; grip?: number | undefined }>

/**
 * The model with a hand floated toward a point of the picture, beside the box, its fingers open and pointing the way
 * it reaches, `amount` of the way from where it is, and grown as it goes from hidden, as Parcel's rest, to its full
 * size. A point past what a hand reaches takes it as far as its range lets, so `Layout.handAt` says where it got to.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const reach = (model: Rig.Model, side: "left" | "right", point: Mark.Point, options: Reach = {}): Rig.Model => {
  const amount = clamp(options.amount ?? 1, 0, 1)
  const grip = clamp(options.grip ?? 0, 0, 1)
  const to = Layout.handFor(model, side, point)
  const from = model.hands[side]
  const at = (key: "x" | "y" | "turn" | "curl" | "point" | "thumb" | "front" | "scale", value: number): number =>
    held(`hands.${side}.${key}`, from[key] + (held(`hands.${side}.${key}`, value) - from[key]) * amount)
  const hand = {
    ...from,
    x: at("x", to.x),
    y: at("y", to.y),
    turn: at("turn", to.turn),
    curl: at("curl", 0.85 * grip),
    point: at("point", 0),
    thumb: at("thumb", 0.35 + 0.55 * grip),
    front: at("front", 0),
    scale: at("scale", Math.max(from.scale, 1))
  }
  return { ...model, hands: side === "left" ? { ...model.hands, left: hand } : { ...model.hands, right: hand } }
}

/**
 * The model with its eyes turned to a point of the picture: straight at it when it is far, and less as it comes
 * within `near` pixels of the eyes, times the character's size.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lookAt = (model: Rig.Model, point: Mark.Point, near = 60): Rig.Model => {
  const from = Layout.eyesAt(model)
  const d = { x: point.x - from.x, y: from.y - point.y }
  const far = Math.max(Math.hypot(d.x, d.y), near * model.body.size, 1e-6)
  return { ...model, eyes: { ...model.eyes, gazeX: clamp(d.x / far, -1, 1), gazeY: clamp(d.y / far, -1, 1) } }
}

// ---------------------------------------------------------------------------------------------- springs and weight

/**
 * A spring: how many times a second it swings, and its damping, a share of the least that stops it swinging: 0 rings
 * for ever, 1 settles with no swing.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spring = Readonly<{ freq?: number | undefined; damping?: number | undefined }>

/**
 * How much of a push is left `t` seconds after it: 1 at the push, ringing about 0 as it settles, and 1 before it. It
 * leaves 1 flat, as a spring let go from rest does, so a number set to `rest + (start - rest) * spring(t)` starts at
 * `start` with no jump in speed. `freq` is 3 and `damping` 0.35 when left out.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const spring = (t: number, options: Spring = {}): number => {
  if (t <= 0) return 1
  const omega = TAU * (options.freq ?? 3)
  const zeta = clamp(options.damping ?? 0.35, 0, 1)
  if (zeta >= 1) return Math.exp(-omega * t) * (1 + omega * t)
  const root = Math.sqrt(1 - zeta * zeta)
  return Math.exp(-zeta * omega * t) * (Math.cos(omega * root * t) + (zeta / root) * Math.sin(omega * root * t))
}

/**
 * How a weight lands: the squash it lands at, as a share of its own; the spring it comes back on; how long until it
 * is still, in seconds; how far it rocks, as a card settling does, in radians of lean; how far it shakes the ground,
 * in pixels, for a camera to use; and how much it stretches in the air, as a share of a hop's stretch.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Weight = Readonly<{ land: number; freq: number; damping: number; settle: number; rock: number; shake: number; stretch: number }>

/**
 * Each member's weight by its move: `bouncy` lands at 0.82 and springs back four times a second, `heavy` lands deep at
 * 0.75, slow at 2.5 a second, and shakes the ground, and `flutter` hardly squashes and rocks from side to side as a
 * card settles.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const MOVES: Readonly<Record<Cast.Move, Weight>> = {
  bouncy: { land: 0.82, freq: 4, damping: 0.32, settle: 0.45, rock: 0, shake: 0, stretch: 1 },
  heavy: { land: 0.75, freq: 2.5, damping: 0.4, settle: 0.7, rock: 0, shake: 6, stretch: 0.6 },
  flutter: { land: 0.94, freq: 3, damping: 0.5, settle: 0.7, rock: 0.12, shake: 0, stretch: 0.4 }
}

const weightOf = (model: Rig.Model, move: Cast.Move | Weight | undefined): Weight =>
  move === undefined ? MOVES[Cast.moveOf(model)] : typeof move === "string" ? MOVES[move] : move

const withBody = (model: Rig.Model, body: Partial<Rig.Model["body"]>): Rig.Model => ({ ...model, body: { ...model.body, ...body } })

const withHands = (model: Rig.Model, f: (side: "left" | "right", hand: Rig.Model["hands"]["left"]) => Rig.Model["hands"]["left"]): Rig.Model => ({
  ...model,
  hands: { ...model.hands, left: f("left", model.hands.left), right: f("right", model.hands.right) }
})

/**
 * The model landing, `since` seconds after it touched down, with its weight: squashed by the weight's `land`, coming
 * back on its spring, the hands dipping with the blow, and a card rocking. Its member's weight when none is given.
 * Before the landing and once it is still, the model as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const settle = (model: Rig.Model, since: number, move?: Cast.Move | Weight): Rig.Model => {
  const weight = weightOf(model, move)
  if (since < 0 || since >= weight.settle) return model
  // The spring, faded to nothing by the end, so the model comes back exactly.
  const push = spring(since, weight) * (1 - smooth(since / weight.settle))
  const fade = 1 - since / weight.settle
  const rock = weight.rock * Math.sin(TAU * 2.2 * since) * fade
  const landed = withBody(model, {
    squash: held("body.squash", model.body.squash * (1 + (weight.land - 1) * push)),
    lean: held("body.lean", model.body.lean + rock)
  })
  return withHands(landed, (side, hand) => ({ ...hand, y: held(`hands.${side}.y`, hand.y - 0.2 * push * (1 - weight.land) / 0.18) }))
}

/**
 * How far a landing shakes the ground `since` seconds after it, in pixels, for a camera to move by: only a heavy
 * weight shakes it, for a fifth of a second, the same at the same time.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const shake = (since: number, move: Cast.Move | Weight): Mark.Point => {
  const weight = typeof move === "string" ? MOVES[move] : move
  if (weight.shake === 0 || since < 0 || since >= 0.2) return { x: 0, y: 0 }
  const fade = 1 - since / 0.2
  return { x: weight.shake * fade * Math.sin(TAU * 23 * since), y: weight.shake * fade * Math.cos(TAU * 17 * since) }
}

// ---------------------------------------------------------------------------------------------- hop

/**
 * A hop from one place to another, in the frame the studio draws in: `from` and `to` are where the foot stands before
 * and after (`Layout.footAt` on the picture), `t0` when the crouch starts and `dur` how long until the landing, in
 * seconds, and `height` how far the arc's top is over the higher of the two, in the frame's units. `lean`, `crouch`,
 * `stretch` and `land` shape the body, and `move` is its weight, its member's when left out. `windup` is how long the
 * crouch is, in seconds, out of `dur`: left out, a quick 0.08 s dip; given, the crouch of a jump that means it, which
 * sinks in seven tenths of it and holds, the brows down and the eyes narrowed, the hands drawn back.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Hop = Readonly<{
  from: Mark.Point
  to: Mark.Point
  t0: number
  dur?: number | undefined
  height?: number | undefined
  lean?: number | undefined
  crouch?: number | undefined
  stretch?: number | undefined
  land?: number | undefined
  move?: Cast.Move | undefined
  windup?: number | undefined
}>

/**
 * A hop at a time: the model, crouched, stretched, leaning or landing; where its foot is in the frame; how far up the
 * arc it is, from 0 on a floor to 1 at the top, for a shadow to fade by; and how far along from `from` to `to`, from
 * 0 to 1, for a scale to change by.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Hopped = Readonly<{ model: Rig.Model; foot: Mark.Point; air: number; along: number }>

/**
 * How long a hop's crouch is, as it is cut from the start of its time: 0.08 seconds, or a fifth of a short hop.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const CROUCH = 0.08

/**
 * When a hop is over: its landing, and its weight's settle after it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const hopEnd = (model: Rig.Model, spec: Hop): number => spec.t0 + (spec.dur ?? 0.55) + weightOf(model, spec.move).settle

/**
 * The parabola under a hop's foot: through `from` and `to`, its top `height` over the higher of the two, as `a u² + b
 * u + c` in the share u of the air time. The top is at `from.y - (4h - Δ)² / 16h` for a bow h over the straight line,
 * so h is the root that puts it at the height asked for.
 */
const arcY = (from: Mark.Point, to: Mark.Point, height: number, u: number): number => {
  const rise = to.y - from.y
  const over = from.y - (Math.min(from.y, to.y) - Math.max(0, height))
  const bow4 = rise + 2 * over + 2 * Math.sqrt(Math.max(0, over * (rise + over)))
  return from.y + rise * u - bow4 * u * (1 - u)
}

/**
 * The model hopping at time `t`: it crouches, springs up stretched and leaning into the way it goes, follows a
 * parabola with its x eased in and out, and lands squashed by its weight, then settles. The hands trail the body by
 * 0.06 seconds, low on the way up and high on the way down, and behind it across. Before `t0` and after `hopEnd` it is
 * the model as it was, with its foot at `from` and then at `to`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const hop = (model: Rig.Model, t: number, spec: Hop): Hopped => {
  const dur = Math.max(0.05, spec.dur ?? 0.55)
  const weight = weightOf(model, spec.move)
  const local = t - spec.t0
  const windup = spec.windup
  const crouchFor = windup === undefined ? Math.min(CROUCH, dur * 0.2) : clamp(windup, 0, dur * 0.6)
  const air = dur - crouchFor
  const dir = spec.to.x >= spec.from.x ? 1 : -1
  const stretch = 1 + ((spec.stretch ?? 1.15) - 1) * weight.stretch
  const crouch = spec.crouch ?? (windup === undefined ? 0.85 : 0.76)
  const lean = spec.lean ?? 0.15
  if (local <= 0) return { model, foot: spec.from, air: 0, along: 0 }
  // The landing, from the frame at t0 + dur on, however its sum rounds.
  if (local >= dur - 1e-9) {
    const landing = spec.land === undefined ? weight : { ...weight, land: spec.land }
    return { model: settle(model, Math.max(0, local - dur), landing), foot: spec.to, air: 0, along: 1 }
  }
  // The share of the air time at a moment, and how far up and along the arc it is.
  const shareAt = (time: number): number => clamp((time - crouchFor) / air, 0, 1)
  const alongAt = (u: number): number => (u + smooth(u)) / 2
  const upAt = (u: number): number => 4 * u * (1 - u)
  const u = shareAt(local)
  if (local < crouchFor) {
    // The crouch: down, leaning back from the way it is about to go, the hands dipping.
    if (windup === undefined) {
      const k = smooth(local / crouchFor)
      const crouched = withBody(model, {
        squash: held("body.squash", model.body.squash * (1 + (crouch - 1) * k)),
        lean: held("body.lean", model.body.lean + dir * 0.05 * k)
      })
      return { model: withHands(crouched, (side, hand) => ({ ...hand, y: held(`hands.${side}.y`, hand.y - 0.1 * k) })), foot: spec.from, air: 0, along: 0 }
    }
    // A windup sinks in seven tenths of its time and holds there, gathering itself: brows down, eyes narrowed, the
    // hands drawn down and back from the way it will go.
    const k = smooth(local / (crouchFor * 0.7))
    const gathered = crouchTo(withBody(model, { lean: held("body.lean", model.body.lean + dir * 0.07 * k) }), (1 - crouch) / 0.28 * k)
    return {
      model: withHands(gathered, (side, hand) => ({ ...hand, x: held(`hands.${side}.x`, hand.x - dir * (side === "left" ? -1 : 1) * 0.08 * k) })),
      foot: spec.from,
      air: 0,
      along: 0
    }
  }
  // Up out of the crouch in a tenth of the air time, stretched; round at the top; a little stretched again to land.
  const squash = u < 0.1
    ? crouch + (stretch - crouch) * smooth(u / 0.1)
    : u < 0.5
    ? 1 + (stretch - 1) * (1 - smooth((u - 0.1) / 0.4))
    : 1 + (stretch - 1) * 0.6 * smooth((u - 0.5) / 0.5)
  const flutter = weight.rock * 0.6 * Math.sin(TAU * 2.2 * local) * Math.sin(Math.PI * u)
  const leaning = -dir * lean * Math.pow(Math.sin(Math.PI * u), 0.6) + dir * 0.05 * (1 - smooth(u / 0.15)) + flutter
  const body = withBody(model, { squash: held("body.squash", model.body.squash * squash), lean: held("body.lean", model.body.lean + leaning) })
  // The hands where the body was 0.06 seconds ago: below it while it rises, above it while it falls, behind it across.
  const ago = shareAt(local - 0.06)
  const up = 0.4 * (upAt(ago) - upAt(u))
  const across = 0.6 * dir * (alongAt(ago) - alongAt(u))
  const trailed = withHands(body, (side, hand) => ({
    ...hand,
    x: held(`hands.${side}.x`, hand.x + (side === "left" ? -1 : 1) * across),
    y: held(`hands.${side}.y`, hand.y + up)
  }))
  const along = alongAt(u)
  return {
    model: trailed,
    foot: { x: spec.from.x + (spec.to.x - spec.from.x) * along, y: arcY(spec.from, spec.to, spec.height ?? 140, u) },
    air: upAt(u),
    along
  }
}

// ---------------------------------------------------------------------------------------------- squash, stretch and lean

/**
 * The model squashed, by a share of its height under 1, or stretched, over 1: its squash multiplied and held to its
 * range, 0.7 to 1.3. Its volume stays the same: the layout takes the square root of the share from its width and its
 * depth as it adds the share to its height.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const squashed = (model: Rig.Model, by: number): Rig.Model => (by === 1 ? model : withBody(model, { squash: held("body.squash", model.body.squash * by) }))

/** The crouch's own numbers at a depth, the squash and the rest, with no check on the depth. */
const crouchTo = (model: Rig.Model, depth: number): Rig.Model =>
  edit(squashed(model, 1 - 0.28 * depth), {
    "body.nod": (v) => v + 0.06 * depth,
    "eyes.left.open": (v) => v * (1 - 0.15 * depth),
    "eyes.right.open": (v) => v * (1 - 0.15 * depth),
    "brows.left.raise": (v) => v - 0.3 * depth,
    "brows.right.raise": (v) => v - 0.3 * depth,
    "brows.angle": (v) => v - 0.2 * depth,
    "hands.left.y": (v) => v - 0.16 * depth,
    "hands.right.y": (v) => v - 0.16 * depth
  })

/**
 * The model crouched, gathering itself before a jump, at a depth from 0, standing, to 1, squashed to 0.72 of its
 * height: nodding forward, the brows down and the eyes narrowed, the hands down. At 0 the model as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const crouch = (model: Rig.Model, depth: number): Rig.Model => {
  const k = clamp(Number.isFinite(depth) ? depth : 0, 0, 1)
  return k === 0 ? model : crouchTo(model, k)
}

/**
 * The model stretched, as it is leaving the ground or falling fast, by an amount from 0 to 1, up to 1.25 of its
 * height: the eyes wide and the brows up, the hands flung up. At 0 the model as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const stretch = (model: Rig.Model, amount: number): Rig.Model => {
  const k = clamp(Number.isFinite(amount) ? amount : 0, 0, 1)
  if (k === 0) return model
  return edit(squashed(model, 1 + 0.25 * k), {
    "eyes.left.open": (v) => v * (1 + 0.1 * k),
    "eyes.right.open": (v) => v * (1 + 0.1 * k),
    "brows.left.raise": (v) => v + 0.3 * k,
    "brows.right.raise": (v) => v + 0.3 * k,
    "hands.left.y": (v) => v + 0.18 * k,
    "hands.right.y": (v) => v + 0.18 * k
  })
}

/**
 * A windup on its own: when it starts, in seconds, how long it takes, and how deep it goes, from 0 to 1.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Windup = Readonly<{ t0: number; dur?: number | undefined; depth?: number | undefined }>

/**
 * The model winding up at time `t`, for a jump or a stomp the studio moves itself: crouching to `depth` (1) in seven
 * tenths of `dur` (0.22 s), eased, and holding there from then on, until whatever it winds up for takes over. Before
 * `t0`, the model as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const windup = (model: Rig.Model, t: number, spec: Windup): Rig.Model => {
  const local = t - spec.t0
  if (local <= 0) return model
  return crouch(model, (spec.depth ?? 1) * smooth(local / (0.7 * Math.max(0.01, spec.dur ?? 0.22))))
}

/**
 * How far a lean goes, in radians: 35 degrees, and at most the 37 a tip's range allows.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const LEAN = { angle: 0.61, most: 0.65 } as const

/**
 * The model leaning by an angle in radians, positive toward the picture's right, as it leans over an edge to poke
 * something below its feet: the whole box tipped over the edge of its foot on that side, which stays where it stands;
 * its eyes looking down that way; the hand on that side reaching down and the other up, for balance. Held to
 * `LEAN.most`. At 0 the model as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lean = (model: Rig.Model, angle: number): Rig.Model => {
  const a = clamp(Number.isFinite(angle) ? angle : 0, -LEAN.most, LEAN.most)
  if (a === 0) return model
  const toward = a > 0 ? 1 : -1
  const k = Math.abs(a) / LEAN.angle
  const [near, far] = toward > 0 ? (["right", "left"] as const) : (["left", "right"] as const)
  return edit(model, {
    // A positive tip turns the box to the left, as a lean does, so a lean to the right is a negative tip.
    "body.tip": (v) => v - a,
    "eyes.gazeX": (v) => v + (0.75 * toward - v) * Math.min(1, k),
    "eyes.gazeY": (v) => v + (-0.75 - v) * Math.min(1, k),
    "brows.left.raise": (v) => v + 0.15 * k,
    "brows.right.raise": (v) => v + 0.15 * k,
    [`hands.${near}.x`]: (v) => v + 0.1 * k,
    [`hands.${near}.y`]: (v) => v - 0.3 * k,
    [`hands.${far}.x`]: (v) => v + 0.12 * k,
    [`hands.${far}.y`]: (v) => v + 0.35 * k
  })
}

/**
 * A lean in time: when it starts, in seconds; its angle, positive toward the picture's right (`LEAN.angle` when left
 * out); how long it takes to go over, `dur` (0.3 s), how long it holds there, `hold` (0.6 s), and how long it takes to
 * come back, `back` (0.35 s).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type LeanOver = Readonly<{ t0: number; angle?: number | undefined; dur?: number | undefined; hold?: number | undefined; back?: number | undefined }>

/**
 * How long a lean's anticipation is: it first leans a little the other way, for 0.1 seconds.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const LEAN_ANTICIPATION = 0.1

/**
 * When a lean is over and the model is itself again.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const leanEnd = (spec: LeanOver): number => spec.t0 + LEAN_ANTICIPATION + (spec.dur ?? 0.3) + (spec.hold ?? 0.6) + (spec.back ?? 0.35)

/**
 * The model leaning over at time `t`: a little the other way first, then over to its angle, overshooting by a tenth
 * before it settles, held, and back upright on a spring. Before `t0` and from `leanEnd` on, the model as it was.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const leanOver = (model: Rig.Model, t: number, spec: LeanOver): Rig.Model => {
  const local = t - spec.t0
  const [dur, hold, back] = [Math.max(0.01, spec.dur ?? 0.3), Math.max(0, spec.hold ?? 0.6), Math.max(0.01, spec.back ?? 0.35)]
  if (local <= 0 || t >= leanEnd(spec)) return model
  const going = local - LEAN_ANTICIPATION
  const ante = -0.12
  const share = going < 0
    ? ante * smooth(local / LEAN_ANTICIPATION)
    : going < dur + hold
    ? ante + (1 - ante) * backOut(going / dur, 0.1)
    : 1 - backOut((going - dur - hold) / back, 0.08)
  return lean(model, (spec.angle ?? LEAN.angle) * share)
}

// ---------------------------------------------------------------------------------------------- the entrance

/**
 * The entrance's timing, in seconds: the card falls for `fall`, lies slapped flat for `slap`, then inflates into the
 * box over `inflate`, in which a left hand the state has grown pops out at `left` and a right one at `right`.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const ENTER = { fall: 0.35, slap: 0.07, inflate: 1.15, left: 0.5, right: 0.6, flat: 0.72, peak: 1.22 } as const

/**
 * The model inflating from one design into another, at a share `p` of `ENTER.inflate`: the design and the pose blended
 * with a little overshoot, each number held to its range, so the squash carries the bounce, up from where `from` has
 * it to 1.22 of `to`'s, down past it to about 0.96 and back on a spring; and each hand's size popping from `from`'s
 * to `to`'s, the left and then the right, overshooting as it comes. At 0 `from` and at 1 `to`, as given.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const inflate = (from: Rig.Model, to: Rig.Model, p: number): Rig.Model => {
  if (p <= 0) return from
  if (p >= 1) return to
  const s = p * ENTER.inflate
  const end = 1 - smooth((p - 0.8) / 0.2)
  const design = backOut(s / 0.45, 0.12)
  const pose = smooth(s / 0.3)
  const isDesign = (key: string): boolean => Rig.DESIGN.some((row) => row.key === key)
  const blended = mixBy(from, to, design, (key) => (isDesign(key) ? design : pose))
  // The squash: up to the peak in 0.18 seconds, then let go on a spring toward the pose's own.
  const peak = to.body.squash * ENTER.peak
  const squash = s < 0.18
    ? from.body.squash + (peak - from.body.squash) * (1 - Math.pow(1 - s / 0.18, 2))
    : to.body.squash + (peak - to.body.squash) * spring(s - 0.18, { freq: 2.8, damping: 0.42 }) * end
  const popped = withHands(withBody(blended, { squash: held("body.squash", squash) }), (side, hand) => {
    const at = side === "left" ? ENTER.left : ENTER.right
    const [start, goal] = [from.hands[side].scale, to.hands[side].scale]
    const grown = 1 - spring(s - at, { freq: 3.5, damping: 0.38 }) * (s > at ? end : 1)
    return { ...hand, scale: held(`hands.${side}.scale`, start + (goal - start) * grown) }
  })
  return popped
}

/**
 * What `enter` takes: when the entrance starts; the cast member it falls in as, the flat when left out, or a model;
 * how far it falls, in the frame's units; and the cast a saved member is in.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Enter = Readonly<{ t0?: number | undefined; from?: string | Rig.Model | undefined; drop?: number | undefined; cast?: ReadonlyArray<Cast.Member> | undefined }>

/**
 * The entrance at a time: the model; its picture, the card's stamp fading into the box's label as it inflates and its
 * shadow fading in as it falls; how far over its floor it is, in the frame's units, for the studio to lift the picture
 * by; and how far up it is, from 0 on the floor to 1 at the start of the fall.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Entered = Readonly<{ model: Rig.Model; picture: Mark.Picture; drop: number; air: number }>

/**
 * When an entrance is over.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const enterEnd = (options: Enter = {}): number => (options.t0 ?? 0) + ENTER.fall + ENTER.slap + ENTER.inflate

const faded = (picture: Mark.Picture, shown: number): Mark.Picture =>
  shown >= 1 ? picture : { ...picture, marks: picture.marks.map((mark) => (mark.id === "shadow" ? Mark.fade(mark, Math.max(0, shown)) : mark)) }

/**
 * The state falling in as a flat card at time `t`: the card drops `drop` units, easing in, its hands hidden; slaps down
 * squashed to 0.72; inflates into the state's own model with overshoot, as `inflate` does; and any hand the state has
 * grown pops out, one at a time. From `enterEnd` on, the state's own model and drawing.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const enter = (state: State, t: number, options: Enter = {}): Entered => {
  const local = t - (options.t0 ?? 0)
  const to = state.model
  const drop = options.drop ?? 260
  if (local >= ENTER.fall + ENTER.slap + ENTER.inflate) return { model: to, picture: draw(state), drop: 0, air: 0 }
  const source = options.from ?? "flat"
  const designed = typeof source === "string" ? Cast.recast(to, source, options.cast) : Cast.recastAs(to, Cast.fromModel(source, { key: source.cast, label: source.name, about: "" }))
  const card = withHands(designed, (_, hand) => ({ ...hand, scale: 0 }))
  if (local < ENTER.fall) {
    const k = Math.max(0, local) / ENTER.fall
    const falling = withBody(card, { squash: held("body.squash", card.body.squash * 1.06) })
    const model = { ...falling, name: to.name, cast: to.cast }
    return { model, picture: faded(draw({ ...state, model }), k * k), drop: drop * (1 - k * k), air: 1 - k * k }
  }
  const slapped = withBody(card, { squash: held("body.squash", card.body.squash * ENTER.flat) })
  const p = (local - ENTER.fall - ENTER.slap) / ENTER.inflate
  const model = { ...inflate(slapped, to, p), name: to.name, cast: to.cast }
  const share = clamp(backOut((p * ENTER.inflate) / 0.45, 0.12), 0, 1)
  return { model, picture: across({ ...state, model: card }, state, model, share), drop: 0, air: 0 }
}
