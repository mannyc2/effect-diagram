/**
 * How a move is made: the box placed in a scene, its pose in time as key poses, its path apart from its timing, the
 * part of it that touches held on what it touches, and what the things it touches do, all as plain data and pure
 * functions of t. A move built here is seekable: `at(t)` gives the same frame for the same t, in any order, with no
 * clock, no state and no browser.
 *
 * A frame is made in this order: its pose, from its keys, each snapping in with a little overshoot and held, as
 * limited animation holds a drawing; the flaps, two frames behind the body, as Luxo Jr.'s shade follows his base;
 * the rocks of a settle; a blink and a breath; where it looks; where it stands, from its spots; and last its touch,
 * the place moved so the part that touches is on its point, so a contact is exact by construction. Each contact that
 * hits holds the whole picture still for a few frames, shakes it a pixel or two and kicks the box back off what it hit,
 * as Sakurai's hit-stop and Vlambeer's screenshake do.
 *
 * The scene is the caller's picture: a page in CSS pixels, a slide, a studio's world. The box's picture is put in it
 * by a `Place`: the point it stands on, `Layout.groundAt`, at `x` and `y`, `scale` times as big. The mittens are
 * never shown: no verb needs them.
 *
 * @since 0.1.0
 */
import type { Mark } from "../../src/index.ts"
import { Drag } from "../../src/drag/index.ts"
import { Act, Engine, type Verbs } from "../../src/score/act/index.ts"
import type * as Emote from "./Emote.ts"
import * as Layout from "./Layout.ts"
import * as Motion from "./Motion.ts"
import * as Props from "./Props.ts"
import * as Rig from "./Rig.ts"

// ---------------------------------------------------------------------------------------------- data

/**
 * A point of the scene.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Point = Mark.Point

/**
 * A box of the scene, as a page's element's box is: its top left corner and its size.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>

/**
 * An edge of the scene to stand or wait on: from `x0` to `x1` across, at `y`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Edge = Verbs.Edge

/**
 * Something a move touches: the id the caller knows it by and its box at rest.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Target = Verbs.Target

/**
 * What of the box touches: its `bottom`, its `top`, the `corner` or `face` that reaches furthest one way, its `flaps`
 * shut on something, the end of its `tape`, its `beam`'s line, or the working point of a `prop`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Touch = "bottom" | "top" | "corner" | "face" | "flaps" | "tape" | "beam" | "prop"

/**
 * A touch: when, in seconds from the move's start; what of the box touches, and for a corner or a face the way it
 * reaches, on the picture, y down; the id of what it touches; where in the scene; what kind of touch it is, which a
 * page can answer with real input (a press for a slam, a poke or a stamp); and for a key typed, the key.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Contact = Act.Touched & Readonly<{ by: Touch }>

/**
 * How something touched moves at a time, as plain JSON a page's element takes as a transform: moved by `dx` and `dy`,
 * scaled by `sx` and `sy`, and turned `rotate` degrees clockwise, each about `origin`, a point of the scene. As CSS
 * writes it: `transform-origin: origin; transform: translate(dx, dy) rotate(rotate) scale(sx, sy)`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type TargetPose = Act.TargetPose

/**
 * A short-lived mark of the scene: an impact's `burst`; packing peanuts for `dust`; `speed` lines behind what moves
 * fast; a `word` such as THUMP; a `postmark` ring left where a slam lands; `ink`, a tick or a cross, or words typed;
 * and a `select`ed box lit up. `age` is how long it has lived of its `life`, in seconds; `size` is in the scene's
 * pixels; `angle` is the way it points, in radians from the scene's right, turning down.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Accent = Act.Accent

/**
 * A prop in the frame: rising out of the box's flaps, `out` of the way from inside to over them, turned `angle`; or set
 * down at a point of the scene.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Held = Readonly<{ prop: Props.Prop; out?: number | undefined; at?: Point | undefined; angle?: number | undefined; scale?: number | undefined }>

/**
 * A frame of a move: the model; where it is; the floor it stands on, if it stands; what it holds; how what it touches
 * moves; the accents; an emote over it and how far through its life; how strongly to draw the afterimages it leaves,
 * from 0 to 1; and how far the whole picture is shaken, in the scene's pixels.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Frame = Act.Frame<Rig.Model> & Readonly<{ held: ReadonlyArray<Held>; emote: Readonly<{ kind: Emote.Kind; p: number; dur: number }> | undefined; trail: number }>

/**
 * Where the box is in the scene: the point it stands on, its picture's `Layout.groundAt`, and how many of the scene's
 * pixels one of its picture's pixels is.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Place = Act.Place

/**
 * A move: its name and the verb it acts; how long it is and when its main touch is, in seconds; every touch; where it
 * starts and ends; the poses its targets keep once it is over, and the marks it leaves, as a postmark; and its frame
 * at any time from 0 to its length. Before 0 it is its first frame and past its length its last.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Move = Act.Move<Rig.Model, Frame, Contact>

/**
 * How the box feels, which retimes a move without reshaping it, as Lasseter's eager and sad hops are one hop: `eager`
 * is quicker and higher with less time on the ground, `sad` slower and lower.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Mood = "calm" | "eager" | "sad"

/**
 * Who performs: the box as it is when the move starts, its scale in the scene, its idle's seed and its mood; and the
 * box it goes on as once the move is over, where something else takes it from there. A move's first frame is `model`
 * and its own pose eases out of it; its last is `then`, eased onto, where it says, and its own pose where it doesn't.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Actor = Readonly<{ model: Rig.Model; scale: number; seed?: number | undefined; mood?: Mood | undefined; then?: Rig.Model | undefined }>

/**
 * A mood's timing: how long each beat takes, as a multiple of the calm one's, and how high a hop goes, as a share.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const TEMPO: Readonly<Record<Mood, Readonly<{ time: number; lift: number }>>> = {
  calm: { time: 1, lift: 1 },
  eager: { time: 0.78, lift: 1.2 },
  sad: { time: 1.55, lift: 0.55 }
}

/**
 * An actor's tempo.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const tempoOf = (actor: Actor): Readonly<{ time: number; lift: number }> => TEMPO[actor.mood ?? "calm"]

// ---------------------------------------------------------------------------------------------- numbers

/**
 * A whole turn, in radians.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const TAU = Math.PI * 2

/**
 * A number held between two others.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const clamp = Motion.clamp

/**
 * A share from 0 to 1 eased in and out, flat at both ends.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const smooth = Motion.smooth

/**
 * How far from one number to another at a share.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lerp = Motion.lerp

/**
 * How far into a span a time is, from 0 at its start to 1 at its end, held there outside it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const span = (t: number, from: number, to: number): number => clamp((t - from) / Math.max(1e-9, to - from), 0, 1)

/**
 * A fall's timing: slow off the mark and fastest as it lands, as a tipped box falls.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const fall = (p: number): number => p * p

/**
 * A knock: how far something struck is from rest, `since` seconds after the blow, from 0 up to about 1 in 50 ms, then
 * ringing back to 0 as a spring at `freq` swings a second.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const knock = (since: number, freq = 2.6, decay = 4): number =>
  since <= 0 ? 0 : (1 - Math.exp(-since / 0.018)) * Math.exp(-decay * since) * Math.cos(TAU * freq * Math.max(0, since - 0.05))

/**
 * A press: how far something pressed is squashed, `since` seconds after the press, 1 at once, back through 0 with one
 * small bounce.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const press = (since: number, hold = 0.06): number => (since < 0 ? 0 : since < hold ? 1 : Motion.spring(since - hold, { freq: 3.2, damping: 0.45 }))

/**
 * The snap a key pose takes to arrive: fast out of the last one, over its mark by a little, and still.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const snap = (p: number): number => Motion.backOut(p, 0.06)

/**
 * How a block rocks to rest after it lands, `since` seconds after, as Housner's rocking block does: from corner to
 * corner, each rock smaller and quicker, every impact keeping `r = 1 - 1.5 sin²α` of its speed, α being the angle of
 * the box's half-width over its half-height, so a cube clacks still at once and a tall box rocks two or three times.
 * Gives the tip, in radians, starting `toward` the side it lands moving to, `first` radians at most.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const rock = (since: number, model: Rig.Model, first: number, toward: number): number => {
  if (since <= 0 || first <= 0) return 0
  const alpha = Math.atan2(model.body.w / Math.sqrt(model.body.squash), model.body.h * model.body.squash)
  const r = clamp(1 - 1.5 * Math.sin(alpha) ** 2, 0.05, 0.9)
  // A bigger block rocks slower, as the root of its half-diagonal: Parcel's, 1.27 units, takes 0.16 s a half-rock.
  const R = Math.hypot(model.body.w, model.body.h * model.body.squash) * model.body.size
  const first0 = 0.16 * Math.sqrt(R / 1.27)
  let at = 0
  let amplitude = first
  let sign = toward >= 0 ? -1 : 1
  for (let n = 0; n < 8 && amplitude > 0.004; n++) {
    // A small rock is a quick one: its time goes as the root of its size.
    const half = first0 * Math.sqrt(amplitude / first)
    if (since < at + half) return sign * amplitude * Math.sin((Math.PI * (since - at)) / half)
    at += half
    amplitude *= r * r
    sign = -sign
  }
  return 0
}

// ---------------------------------------------------------------------------------------------- the scene

/**
 * The point of the box's picture a `Place` puts in the scene: the point it stands on, with no hop.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const anchorOf = (model: Rig.Model): Point => Layout.groundAt(model)

/**
 * A point of the box's picture in the scene.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toScene = (place: Place, model: Rig.Model, p: Point): Point => Engine.toScene(anchorOf(model), place, p)

/**
 * A point of the scene in the box's picture.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toPicture = (place: Place, model: Rig.Model, p: Point): Point => Engine.toOwn(anchorOf(model), place, p)

/**
 * How many of the scene's pixels one unit of the box's size is.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const unitOf = (actor: Actor): number => Layout.PICTURE.unit * actor.model.body.size * actor.scale

/**
 * A point of the scene where a target's pose moves it: scaled and turned about its origin, then moved.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const posed: (pose: TargetPose, p: Point) => Point = Act.posed

/**
 * A target at rest at a time: no move, no scale and no turn.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const rest: (target: string, t: number, origin: Point) => TargetPose = Act.rest

/**
 * The middle of a box.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const middleOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })

// ---------------------------------------------------------------------------------------------- the model

/**
 * The model with numbers written by key, each held to its row's range.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const put = (model: Rig.Model, values: Readonly<Record<string, number>>): Rig.Model =>
  Object.entries(values).reduce((out, [key, value]) => {
    const row = Rig.rowOf(key)
    const held = row === undefined || ("kind" in row && row.kind === "choice") ? value : clamp(value, row.min, row.max)
    return Drag.setAt(out, Rig.pathOf(key), held)
  }, model)

/**
 * The model with numbers added to by key, each held to its row's range.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const add = (model: Rig.Model, values: Readonly<Record<string, number>>): Rig.Model =>
  put(model, Object.fromEntries(Object.entries(values).map(([key, value]) => [key, numberOf(model, key) + value])))

/**
 * A number of the model by its key.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const numberOf = (model: Rig.Model, key: string): number => {
  const value = Drag.getAt(model, Rig.pathOf(key))
  return typeof value === "number" ? value : 0
}

/**
 * The model with no mittens: each hand's size 0, so it is drawn but never seen and two frames still blend.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const handless = (model: Rig.Model): Rig.Model => put(model, { "hands.left.scale": 0, "hands.right.scale": 0 })

/**
 * The model turned toward a direction across the picture, 1 to its right and -1 to its left, as far as its rest turn
 * shows the other way: its face still seen, its side toward the way it goes. 0 turns it square to the eye.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const facing = (model: Rig.Model, dir: number): Rig.Model => {
  const yaw = Math.abs(model.body.yaw)
  const turn = dir === 0 ? -model.body.yaw : (dir > 0 ? yaw : -yaw) - model.body.yaw
  return put(model, { "body.turn": clamp(turn, -1, 1) })
}

// ---------------------------------------------------------------------------------------------- keys and spots

/**
 * A key pose: the model it holds, when it starts to arrive, how long it takes, in seconds, and how: `snap` when left
 * out.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Key = Readonly<{ t: number; model: Rig.Model; dur?: number | undefined; ease?: Motion.Ease | undefined }>

/**
 * How long a key pose takes to arrive when its key gives no time: three frames at 30 a second.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const SNAP = 0.09

/** A key's ease as the engine takes it: a function, where Parcel's may be a named easing. */
const easeOf = (ease: Motion.Ease | undefined): ((p: number) => number) | undefined => (ease === undefined ? undefined : (p: number) => Motion.eased(ease, p))

/** Keys as the engine takes them. */
const engineKeys = (keys: readonly [Key, ...ReadonlyArray<Key>]): readonly [Engine.Key<Rig.Model>, ...ReadonlyArray<Engine.Key<Rig.Model>>] => {
  const [first, ...rest] = keys.map((key): Engine.Key<Rig.Model> => ({ t: key.t, model: key.model, dur: key.dur, ease: easeOf(key.ease) }))
  return [first ?? { t: 0, model: keys[0].model }, ...rest]
}

/** How a key with no time or ease of its own arrives: in three frames, snapping in with a little overshoot. */
const KEYS = { dur: SNAP, ease: (p: number) => snap(p) }

/**
 * The pose at a time from key poses in time order: each arrives over its time and holds until the next starts.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const keyed = (keys: readonly [Key, ...ReadonlyArray<Key>], t: number): Rig.Model => Engine.keyed(Motion.mix, engineKeys(keys), t, KEYS)

/**
 * Where the box stands from a time: the point of the scene, how long it takes to get there from the last spot, how
 * high over the straight line its path bows, as a hop's does, in the scene's pixels, and its timing. The path and the
 * timing are apart, as Lasseter keyed Luxo Jr.'s hops: the timing eases the share of the way along the path, and the
 * path's bow is a function of that share, so a quick hop keeps its arc and a mood retimes it without reshaping it.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spot = Readonly<{ t: number; at: Point; dur?: number | undefined; arc?: number | undefined; ease?: Motion.Ease | undefined }>

/** Spots as the engine takes them. */
const engineSpots = (spots: readonly [Spot, ...ReadonlyArray<Spot>]): readonly [Engine.Spot, ...ReadonlyArray<Engine.Spot>] => {
  const [first, ...rest] = spots.map((spot): Engine.Spot => ({ t: spot.t, at: spot.at, dur: spot.dur, arc: spot.arc, ease: easeOf(spot.ease) }))
  return [first ?? { t: spots[0].t, at: spots[0].at }, ...rest]
}

/**
 * Where the box stands at a time, from spots in time order.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const spotted = (spots: readonly [Spot, ...ReadonlyArray<Spot>], t: number): Point => Engine.spotted(engineSpots(spots), t)

// ---------------------------------------------------------------------------------------------- touches

/**
 * Where a part of the box touches on its picture: the middle of its bottom, as low as it reaches; its highest point; the point of its outline furthest
 * `toward` a way, the middle of its two flaps' free edges, the end of its tape, or the middle of its beam's line.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const touchOn = (model: Rig.Model, by: Exclude<Touch, "prop">, toward: Point = { x: 1, y: 0 }): Point => {
  switch (by) {
    case "bottom":
      return Layout.footAt(model)
    case "top":
      return Layout.crownOf(model).top
    case "corner":
    case "face":
      return Layout.extremeAt(model, toward)
    case "flaps": {
      const [a, b] = [Layout.flapTipAt(model, "left"), Layout.flapTipAt(model, "right")]
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
    case "tape":
      return Layout.tapeEndAt(model)
    case "beam": {
      const [a, b] = Layout.beamAt(model)
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }
  }
}

/**
 * Where a held prop is drawn in the scene: rising out of the flaps, or set down where it says.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const heldPlacing = (frame: Frame, held: Held): Props.Placing => {
  const unit = Layout.PICTURE.unit * frame.model.body.size * frame.place.scale * (held.scale ?? 1)
  if (held.at !== undefined) return { at: held.at, angle: held.angle ?? 0, unit }
  // Out of the opening: from deep in the box, its grip at the top's middle less a unit, to over the flaps.
  const top = toScene(frame.place, frame.model, Layout.crownOf(frame.model).top)
  const mouth = { x: top.x, y: top.y + 0.25 * unit }
  const out = held.out ?? 1
  return { at: { x: mouth.x, y: mouth.y + (1 - out) * 1.1 * unit - out * 0.55 * unit }, angle: (held.angle ?? 0) - frame.model.body.tip - frame.model.body.lean, unit }
}

/**
 * Where a part of the box touches in a frame, in the scene.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const touchAt = (frame: Frame, by: Touch, toward?: Point): Point => {
  if (by === "prop") {
    const held = frame.held[0]
    if (held === undefined) return toScene(frame.place, frame.model, touchOn(frame.model, "top"))
    return Props.toFrame(heldPlacing(frame, held))(Props.workOf(held.prop))
  }
  return toScene(frame.place, frame.model, touchOn(frame.model, by, toward))
}

/**
 * The box as the engine's rig: it stands on `Layout.groundAt`, touches by `touchOn`, aims its tape, its beam and its
 * eyes, sets and reads its numbers by key, blends two models, breathes with its mittens hidden, and tips over its
 * leading bottom edge by `body.tip`, as far as 1.3 radians.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const RIG: Engine.Rig<Rig.Model, Exclude<Touch, "prop">> = {
  anchor: anchorOf,
  touch: (model, by, toward) => touchOn(model, by, toward),
  aim: (model, by, at, weight) => {
    if (by === "look") return Motion.lookAt(model, at)
    if (by !== "tape" && by !== "beam") return undefined
    const aim = Layout.tapeFor(model, at)
    return by === "tape"
      ? put(model, { "tape.x": aim.x, "tape.y": aim.y, "tape.reach": lerp(model.tape.reach, 1, weight) })
      : put(model, { "beam.x": aim.x, "beam.y": aim.y, "beam.on": lerp(model.beam.on, 1, weight) })
  },
  set: (model, values) => put(model, values),
  get: (model, key) => numberOf(model, key),
  mix: (a, b, p) => Motion.mix(a, b, p),
  idle: (model, t, options) => handless(Motion.idle(model, t, options)),
  tip: { key: "body.tip", most: 1.3 }
}

/**
 * A touch held on a point of the scene, as the engine's pin: the box moved so the part is on it, or its tape run out
 * and its beam turned to it; with a `floor`, tipped over its leading edge until the part is as high as the point.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Pin = Engine.Pin<Exclude<Touch, "prop">>

/**
 * How high a part of the box reaches over its floor, in the scene's pixels, tipped over its leading edge the way
 * `toward` says from upright to `most`: the lowest and the highest.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const reachOf = (model: Rig.Model, by: Exclude<Touch, "prop">, toward: Point, scale: number, most = 1.3): Readonly<{ low: number; high: number }> => {
  const sign = toward.x >= 0 ? 1 : -1
  return Engine.band((tip) => {
    const m = put(model, { "body.tip": -sign * tip })
    return (anchorOf(m).y - touchOn(m, by, toward).y) * scale
  }, 0, most)
}

/**
 * The tip that brings a part of the box, tipped over its leading bottom edge the way `toward` says, to a height over
 * its floor in the scene's pixels; 0 when the part is no higher than that untipped, `most` when it is still higher
 * that far over.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const tipTo = (model: Rig.Model, by: Exclude<Touch, "prop">, toward: Point, height: number, scale: number, most = 1.3): number => Engine.tipTo(RIG, model, by, toward, height, scale, most)

// ---------------------------------------------------------------------------------------------- building a move

/**
 * An accent's life in a plan: its kind, when it starts, how long it lives, where, how big, which way, its words, its
 * box.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spark = Act.Spark

/**
 * A settle after a landing: from `t`, the box rocks to rest as its proportions say, first `first` radians, toward
 * `toward`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Settle = Readonly<{ t: number; first: number; toward: number }>

/**
 * Everything a move is made from, in its own time, before its freezes: the engine's plan over the box, its keys and
 * spots with eases that may be named, and the box's own: what it holds, its emotes, settles and afterimages, and how
 * far behind the body its flaps follow, in seconds, two frames by default; and the models it starts from and hands on
 * to, its actor's, which its first and last frames are.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Plan = Omit<Engine.Plan<Rig.Model, Exclude<Touch, "prop">, object, Contact>, "keys" | "spots" | "extra"> & Readonly<{
  keys: readonly [Key, ...ReadonlyArray<Key>]
  spots: readonly [Spot, ...ReadonlyArray<Spot>]
  held?: ((t: number) => ReadonlyArray<Held>) | undefined
  emotes?: ReadonlyArray<Readonly<{ kind: Emote.Kind; t: number; dur: number }>> | undefined
  settles?: ReadonlyArray<Settle> | undefined
  trail?: ReadonlyArray<readonly [from: number, to: number]> | undefined
  flapLag?: number | undefined
  from?: Rig.Model | undefined
  then?: Rig.Model | undefined
}>

/**
 * A move from its plan, built by the engine over the box's rig. Its contacts and its length are moved later by the
 * holds of the freezes before them; a contact's own freeze starts on it, so the frame of a contact is the first of its
 * hold.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const build = (plan: Plan): Move => joined(own(plan), plan.from, plan.then)

/** How long a move takes to ease out of the model it starts from, and onto the one it hands on to, in seconds. */
const JOIN = { in: 0.1, out: 0.16 } as const

/**
 * A move that starts from one model and hands on to another: its first frame is `from` and its own pose eases out of
 * it over a tenth of a second, and its last is `then`, eased onto over its last 0.16 s, as a film cuts from one act
 * to the next with nothing to hide the joins.
 */
const joined = (move: Move, from: Rig.Model | undefined, then: Rig.Model | undefined): Move => {
  if (from === undefined && then === undefined) return move
  return {
    ...move,
    at: (t) => {
      const frame = move.at(t)
      const started = from === undefined ? frame.model : Motion.mix(from, frame.model, smooth(clamp(t / JOIN.in, 0, 1)))
      const model = then === undefined ? started : Motion.mix(then, started, smooth(clamp((move.length - t) / JOIN.out, 0, 1)))
      return model === frame.model ? frame : { ...frame, model }
    }
  }
}

const own = (plan: Plan): Move => {
  const lag = plan.flapLag ?? 0.067
  const settles = plan.settles ?? []
  const keys = engineKeys(plan.keys)
  return Engine.build(RIG, {
    ...plan,
    keys,
    spots: engineSpots(plan.spots),
    adjust: (t, body) => {
      // The flaps follow two frames behind the body, as Luxo Jr.'s shade follows his base.
      const behind = lag <= 0 ? body : Engine.keyed(Motion.mix, keys, Math.max(0, t - lag), KEYS)
      const flapped = put(body, { "flaps.left.open": behind.flaps.left.open, "flaps.right.open": behind.flaps.right.open })
      const posedModel = plan.adjust?.(t, flapped) ?? flapped
      return settles.reduce((out, settle) => add(out, { "body.tip": rock(t - settle.t, out, settle.first, settle.toward) }), posedModel)
    },
    extra: (t) => {
      const emote = (plan.emotes ?? []).find((each) => t >= each.t && t < each.t + each.dur)
      return {
        held: plan.held?.(t) ?? [],
        emote: emote === undefined ? undefined : { kind: emote.kind, p: (t - emote.t) / emote.dur, dur: emote.dur },
        trail: (plan.trail ?? []).some(([from, to]) => t >= from && t < to) ? 1 : 0
      }
    }
  }, KEYS)
}

// ---------------------------------------------------------------------------------------------- a sequence

/**
 * Moves one after another as one move: each starts where the last ended in time, its contacts moved to the
 * sequence's time, the first `blend` seconds of each eased in from the last's final pose, each target's pose kept from
 * the move that last left it posed until a later move poses it again, and the marks each leaves kept after it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const seq = (moves: readonly [Move, ...ReadonlyArray<Move>], blend = 0.1): Move => Act.seq(moves, Motion.mix, blend)

/**
 * Every pose of every target over a move, one per frame at `fps`, as a page's element poses take them: plain JSON.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const track = (move: Move, fps = 30): ReadonlyArray<TargetPose> => Act.track(move, fps)
