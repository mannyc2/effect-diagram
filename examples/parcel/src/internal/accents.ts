/**
 * How Parcel's accents look (`Accents`): each drawn into a scene by its age, the spike's looks
 * (`benchmark/hero-v3/spike/scene.ts`) mark by mark, and the numbers that say when each is set off and how long it
 * lives. Lengths of space are stage px at scale 1, times Parcel's scale where it stands, and of time ms.
 */
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import type * as Script from "effect-diagram/Script"
import type * as Stage from "effect-diagram/Stage"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import { PARCEL } from "../Constants.ts"
import * as Drawing from "../Drawing.ts"
import type { State } from "../State.ts"

type Point = Scene.Point

/** When each accent is set off, how long it lives, and how it looks, each number written once. */
export const LOOKS = {
  /** The accents' yellow, an emote word's ink outline, and the white of a burst's ring and of speed lines. */
  yellow: "#ffd23f",
  ink: "#141414",
  white: "#ffffff",
  /** Seven cream puffs for 0.55 s, as big as the feet's speed over 1800 px/s, within 0.7 and 1.5. */
  dust: { colour: "#efe7da", puffs: 7, life: 550, per: 1800, size: { minimum: 0.7, maximum: 1.5 } },
  /**
   * Nine rays and a ring for 0.38 s on every press, from the middle of the part pressed, as big as its force over
   * 1600, within 0.9 and 1.5: the spike's 0.9 for a tab hop, 1.5 for the pound.
   */
  burst: { rays: 9, life: 380, per: 1600, size: { minimum: 0.9, maximum: 1.5 } },
  /**
   * Three white lines over a flight whose feet travel 500 px or more, from its takeoff to its touchdown: as long as
   * five times the way the feet went in the last 1/30 s (none under 4 px), at most 220; starting 85 over the feet and
   * 70 behind them, one 46 to either side; fading in over 80 ms and out over the last 120.
   */
  speed: {
    travel: 500,
    sample: 1000 / 30,
    slow: 4,
    per: 5,
    most: 220,
    rise: 85,
    behind: 70,
    width: 5,
    opacity: 0.55,
    in: 80,
    out: 120,
    lines: [[-46, 0.8], [0, 1], [46, 0.7]]
  },
  /** Over a flip, or a hop whose feet travel 500 px or more: the line drawn 40 and 80 ms back, at 0.28 and half that. */
  afterimage: { travel: 500, back: [40, 80], opacity: 0.28 },
  /**
   * A word over its head just after a pose comes in, or a press made while it holds a pose lands, held a while; and
   * "THUMP" beside it on a pound's contact (the spike's 190 and 60 px at its scale of 0.85, at 0.62 of the size),
   * already on its way out 10 ms before it, so the contact's frame shows it small: Arial Black, yellow, outlined in
   * ink, tilted. It pops out to 1.15 its size and past it in 0.12 s (a back-out), settles in 0.12 s, holds, then fades
   * in 0.25 s.
   */
  emote: {
    poses: [
      { pose: "notice", word: "!", hold: 550 },
      { pose: "thinking", word: "?", hold: 500 },
      { pose: "delight", word: "!", hold: 600 }
    ],
    /** A word over its head comes out this long after its moment, as the reference's do after a beat's frame. */
    late: 40,
    presses: [{ pose: "delighted", word: "!", hold: 600 }],
    pound: { word: "THUMP", hold: 550, after: -10, tilt: 6, scale: 0.62, at: { x: 190 / 0.85, y: -60 / 0.85 } },
    at: { x: 30, y: -245 },
    font: "Arial Black",
    weight: 900,
    size: 78,
    outline: 9,
    tilt: -8,
    pop: { length: 120, to: 1.15, back: 3 },
    settle: 120,
    fade: 250,
    /** How far a line of type's middle is over its baseline, in ems: the word's point is its middle. */
    middle: 0.35
  },
  /** A dashed ring 8 px round a part, marching 60 px a second, from 50 ms into the lean to 150 ms after the touch. */
  halo: {
    lead: 50,
    after: 150,
    pad: 8,
    radius: 12,
    width: 3,
    dash: [10, 8],
    march: 60,
    opacity: 0.85,
    in: 200,
    out: 300
  },
  /**
   * A wavy stroke 5 px under the words, from 2 px into them to 40 px ahead of its feet, grown over 0.4 s while it reads;
   * when the pose goes it stays on the page, held where the reading left it, as the spike's did to the film's end.
   * Drawn once it is 2 px long.
   */
  marker: {
    pose: "reading",
    width: 7,
    step: 12,
    wave: 0.21,
    swing: 1.6,
    opacity: 0.9,
    inset: 2,
    below: 5,
    ahead: 40,
    least: 2,
    grow: 400
  }
} as const

/** What an accent draws into a scene under its id, `age` ms after its birth, at `time` on the line. */
export type Painter<R> = (
  scene: Scene.Scene,
  id: string,
  age: number,
  time: number
) => Effect.Effect<Scene.Scene, never, R>

type Line<R> = Script.Line<State, R>

const unit = (p: number): number => Number.clamp(p, { minimum: 0, maximum: 1 })
/** The spike's curves: smoothstep, a cubic ease out, and a back-out pulled `back` past its end. */
const smooth = (p: number): number => {
  const s = unit(p)
  return s * s * (3 - 2 * s)
}
const easeOutCubic = (p: number): number => 1 - (1 - unit(p)) ** 3
const backOut = (p: number, back: number): number => {
  const q = unit(p) - 1
  return q * q * ((back + 1) * q + back) + 1
}

/** An emote word's size `age` ms into its life: out to 1.15 and past it, settled back to 1, then 1. */
export const pop = (age: number): number => {
  const { back, length, to } = LOOKS.emote.pop
  return age < length
    ? backOut(age / length, back) * to
    : Motion.lerp(to, 1, smooth((age - length) / LOOKS.emote.settle))
}

/** Where Parcel stands at a time, and its scale. */
export const placeAt = <R>(line: Line<R>, time: number) =>
  Effect.map(line.at(Math.max(0, time)), (state) => state.place)

/** Seven puffs thrown out along the floor and up, growing as they thin. */
export const dust = (at: Point, k: number): Painter<never> => (scene, id, age) => {
  const e = easeOutCubic(age / LOOKS.dust.life)
  const last = LOOKS.dust.puffs - 1
  const puff = (i: number): Scene.Mark => {
    const a = Math.PI * (i / last)
    const r = (7 + 13 * e * (0.7 + 0.3 * Math.sin(i * 2.1))) * k
    return {
      _tag: "Ellipse",
      id: `${id}/${i}`,
      role: "decoration",
      cx: at.x + Math.cos(a) * (58 + 70 * e) * k,
      cy: at.y - (6 + 26 * e * Math.sin(a)) * k,
      rx: r,
      ry: r,
      paint: { fill: LOOKS.dust.colour, opacity: 0.7 * (1 - e) }
    }
  }
  return Effect.succeed(Scene.overlay(scene, Array.map(Array.range(0, last), puff)))
}

/** Rays flung out from the point of contact, thinning, and a white ring opening round it. */
export const burst = (at: Point, k: number): Painter<never> => (scene, id, age) => {
  const e = easeOutCubic(age / LOOKS.burst.life)
  const [near, far] = [(14 + 34 * e) * k, (30 + 58 * e) * k]
  const ray = (i: number): Scene.Mark => {
    const a = (i / LOOKS.burst.rays) * 2 * Math.PI + 0.3
    const [cos, sin] = [Math.cos(a), Math.sin(a)]
    return {
      _tag: "Path",
      id: `${id}/${i}`,
      role: "decoration",
      outline: Scene.polyline([{ x: at.x + cos * near, y: at.y + sin * near }, {
        x: at.x + cos * far,
        y: at.y + sin * far
      }]),
      paint: { stroke: LOOKS.yellow, strokeWidth: (7 * (1 - e) + 1.5) * k, cap: "round", opacity: 1 - e * e }
    }
  }
  const ring: Scene.Mark = {
    _tag: "Ellipse",
    id: `${id}/ring`,
    role: "decoration",
    cx: at.x,
    cy: at.y,
    rx: (10 + 40 * e) * k,
    ry: (10 + 40 * e) * k,
    paint: { stroke: LOOKS.white, strokeWidth: 4 * (1 - e) * k + 0.5, opacity: 0.9 * (1 - e) }
  }
  return Effect.succeed(Scene.overlay(scene, [...Array.map(Array.range(0, LOOKS.burst.rays - 1), ray), ring]))
}

/**
 * Lines trailing behind the body the way its feet go, as long as they went in the last 1/30 s: measured since its
 * birth while it is younger than that, so a flight that falls in from nowhere has no way it came from.
 */
export const speedLines = <R>(line: Line<R>, life: number): Painter<R> => (scene, id, age, time) => {
  const { behind, most, per, rise, sample, slow } = LOOKS.speed
  const since = Math.min(sample, age)
  return since <= 0 ? Effect.succeed(scene) : Effect.map(
    Effect.all([placeAt(line, time), placeAt(line, time - since)], { concurrency: 1 }),
    ([now, then]) => {
      const s = now.scale
      const went = Math.hypot(now.x - then.x, now.y - then.y)
      const speed = (went * sample) / since
      if (speed < slow) return scene
      const [ux, uy] = [(now.x - then.x) / went, (now.y - then.y) / went]
      const length = Math.min(most, speed * per) * s
      const fade = Math.min(1, age / LOOKS.speed.in, (life - age) / LOOKS.speed.out)
      return Scene.overlay(
        scene,
        Array.map(LOOKS.speed.lines, ([off, k], i): Scene.Mark => {
          const from = { x: now.x - (uy * off + ux * behind) * s, y: now.y + (ux * off - uy * behind - rise) * s }
          return {
            _tag: "Path",
            id: `${id}/${i}`,
            role: "decoration",
            outline: Scene.polyline([from, { x: from.x - ux * length * k, y: from.y - uy * length * k }]),
            paint: {
              stroke: LOOKS.white,
              strokeWidth: LOOKS.speed.width * s,
              cap: "round",
              opacity: LOOKS.speed.opacity * fade
            }
          }
        })
      )
    }
  )
}

/** The line's own drawing a moment back and two moments back, the farther the fainter and under the nearer. */
export const afterimages = <R>(line: Line<R>): Painter<R> => (scene, id, _age, time) =>
  Effect.reduce(
    Array.reverse(Array.map(LOOKS.afterimage.back, (back, k) => ({ back, k }))),
    () => scene,
    (host, { back, k }) =>
      Effect.map(line.scene(Math.max(0, time - back)), (ghost) =>
        Scene.place(
          host,
          Scene.filter(ghost, (m) => m.part !== "shadow"),
          {
            id: `${id}/${k}`,
            opacity: LOOKS.afterimage.opacity / (k + 1)
          }
        ))
  )

/** A word at a point, tilted, outlined in ink: popped out past its size, settled, held, then faded. */
export const emote = (word: string, at: Point, k: number, tilt: number, hold: number): Painter<never> =>
(
  scene,
  id,
  age
) => {
  const size = LOOKS.emote.size * k
  const pose: Scene.Pose = { rotate: tilt, scale: pop(age), origin: at }
  const text = (part: string, paint: Scene.Paint): Scene.Mark => ({
    _tag: "Text",
    id: `${id}/${part}`,
    role: "decoration",
    x: at.x,
    y: at.y + LOOKS.emote.middle * size,
    lines: [word],
    widths: [0],
    font: { family: LOOKS.emote.font, size, weight: LOOKS.emote.weight },
    anchor: "middle",
    pose,
    paint
  })
  // The outline under the word, as one fading group: a stroke painted under the fill, its inner half hidden.
  const opacity = age > hold ? 1 - smooth((age - hold) / LOOKS.emote.fade) : 1
  return Effect.succeed(Scene.group(scene, { id, opacity }, [
    text("outline", { fill: LOOKS.ink, stroke: LOOKS.ink, strokeWidth: LOOKS.emote.outline * k }),
    text("word", { fill: LOOKS.yellow })
  ]))
}

/** A dashed rounded ring round a box, marching, faded in and out over its life. */
export const halo = (box: Stage.Box, life: number): Painter<never> => (scene, id, age) => {
  const { pad } = LOOKS.halo
  const shown = Math.min(1, age / LOOKS.halo.in, (life - age) / LOOKS.halo.out)
  const ring: Scene.Mark = {
    _tag: "Rect",
    id,
    role: "decoration",
    x: box.x - pad,
    y: box.y - pad,
    width: box.width + 2 * pad,
    height: box.height + 2 * pad,
    radius: LOOKS.halo.radius,
    paint: {
      stroke: LOOKS.yellow,
      strokeWidth: LOOKS.halo.width,
      dash: LOOKS.halo.dash,
      dashOffset: (-age / 1000) * LOOKS.halo.march,
      opacity: LOOKS.halo.opacity * shown
    }
  }
  return Effect.succeed(Scene.overlay(scene, [ring]))
}

/**
 * A wavy stroke under words from `from`, grown out to just ahead of Parcel's feet while it reads, and held where it
 * reached once the reading is over at `read`.
 */
export const marker = <R>(line: Line<R>, from: Point, read: number): Painter<R> => (scene, id, age, time) =>
  Effect.map(placeAt(line, Math.min(time, read)), (place) => {
    const { ahead, grow, least, step, swing, wave } = LOOKS.marker
    const to = from.x + smooth(age / grow) * (Math.max(from.x, place.x + ahead * place.scale) - from.x)
    if (to - from.x < least) return scene
    const across: Array<Point> = []
    for (let x = from.x + step; x < to; x += step) across.push({ x, y: from.y + Math.sin(x * wave) * swing })
    const stroke: Scene.Mark = {
      _tag: "Path",
      id,
      role: "decoration",
      outline: Scene.polyline([from, ...across, { x: to, y: from.y }]),
      paint: {
        stroke: LOOKS.yellow,
        strokeWidth: LOOKS.marker.width,
        cap: "round",
        opacity: LOOKS.marker.opacity
      }
    }
    return Scene.overlay(scene, [stroke])
  })

/** Where a marker under a part's words starts: into the words and under them; none for a part the stage lacks. */
export const underline = (snapshot: Stage.Snapshot, part: string): Option.Option<Point> =>
  Option.map(HashMap.get(snapshot.parts, part), (shape) => {
    const boxes: Array.NonEmptyReadonlyArray<Stage.Box> = Array.match(shape.words ?? [], {
      onEmpty: () => Array.of(shape.box),
      onNonEmpty: (words) => Array.map(words, (w) => w.box)
    })
    return {
      x: Array.min(Array.map(boxes, (b) => b.x), Number.Order) + LOOKS.marker.inset,
      y: Array.max(Array.map(boxes, (b) => b.y + b.height), Number.Order) + LOOKS.marker.below
    }
  })

/**
 * Its shadow on the stage's surface under its feet, as its drawing casts one; none offstage, over nothing, or when its
 * state names a surface and its own drawing casts it.
 */
export const shadowOf = (snapshot: Stage.Snapshot, state: State): ReadonlyArray<Scene.Mark> =>
  state.on === "" || state.shadow !== undefined
    ? []
    : Option.match(
      Scene.surfaceUnder(snapshot.surfaces, state.place, { slop: PARCEL.underSlop * state.place.scale }),
      { onNone: () => [], onSome: (floor) => [Drawing.shadow(state.place, floor.y, state.look)] }
    )
