/**
 * Parcel's verbs as specs the Seek engine solves, beside `Moves.ts`, where each verb is code that works out its own
 * positions. A spec here is data: keys in time from the touch, each a state named by a patch of the rig's numbers, and
 * on the touch the numbers the engine may move and what the drawing must show there. The engine draws each candidate
 * with `Scene` and reads the goals off its marks, so a touch is held to the picture, not to the model's point.
 *
 * The state holds all a frame of the kit draws, so a frame is drawn from it alone (`frameOf`): the box's model, where it
 * stands and the floor under it, each thing a verb touches posed about its middle, the props it holds, and its sparks,
 * the marks with a life a verb leaves: an accent, a shake of the picture, the afterimages' trail and an emote, each from
 * a millisecond of the score's clock for as long as it lives. The engine sets the state's `clock` to the millisecond it
 * plays, so a spark's age is read off the state. A target is drawn as a mark of its own, under the box, by its id, so a
 * goal reads it as it reads a flap. An act brings its targets and its sparks on as it starts, by its `enter`.
 *
 * @since 0.1.0
 */
import { JsonPointer } from "effect"
import type { Box, Mark, Picture, Point } from "../../src/model/Mark.ts"
import type * as Problem from "../../src/model/Problem.ts"
import type { Act } from "../../src/score/act/index.ts"
import { Seek } from "../../src/score/seek/index.ts"
import type * as Emote from "./Emote.ts"
import * as Layout from "./Layout.ts"
import * as Motion from "./Motion.ts"
import * as Moves from "./Moves.ts"
import * as P from "./Perform.ts"
import * as Poses from "./Poses.ts"
import * as Rig from "./Rig.ts"
import * as Scene from "./Scene.ts"

/**
 * A thing a verb touches, as the state holds it: its box at rest in the scene, moved by `dx` and `dy`, scaled `sx` and
 * `sy` each way and turned `turn` degrees, all about its middle.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Posed = Readonly<{ box: Box; dx: number; dy: number; sx: number; sy: number; turn: number }>

/**
 * A mark with a life a verb leaves, from `t`, a millisecond of the score's clock, for `life` milliseconds, or for good
 * where it has none: an accent of the act kit's kinds, drawn in the box's style; a `shake` of the whole picture `by`
 * pixels, dying away, the box kicked by `kick` off what it hit; the afterimages' `trail`; or an `emote` over the box.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spark = Readonly<{
  kind: Act.Kind | "shake" | "trail" | "emote"
  t: number
  life?: number
  at?: Point
  size?: number
  angle?: number
  text?: string
  box?: Box
  by?: number
  kick?: Point
  emote?: Emote.Kind
}>

/**
 * What the engine moves, and all a frame draws: the box's model, where it stands, the floor under it or `null` in the
 * air, each thing it touches by id, the props it holds, its sparks, and the millisecond it is at.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type State = Readonly<{
  model: Rig.Model
  place: Act.Place
  floor: number | null
  targets: Readonly<Record<string, Posed>>
  held: ReadonlyArray<P.Held>
  sparks: ReadonlyArray<Spark>
  clock: number
}>

/**
 * A thing touched at rest: not moved, scaled or turned.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const REST = { dx: 0, dy: 0, sx: 1, sy: 1, turn: 0 } as const

/** A target's id as a key of a JSON pointer. */
const keyOf = JsonPointer.escapeToken

/**
 * A JSON pointer to one of a target's numbers in the state.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const targetPath = (id: string, key: keyof typeof REST): string => `/targets/${keyOf(id)}/${key}`

/**
 * A target's numbers by name as a patch of the state: `dx`, `dy`, `sx`, `sy` and `turn`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const pose = (id: string, values: Readonly<Partial<Record<keyof typeof REST, number>>>): ReadonlyArray<Problem.Edit> =>
  Object.entries(values).map(([key, value]) => ({ op: "replace", path: targetPath(id, key as keyof typeof REST), value }))

/**
 * A target brought on at rest, for an act's `enter`: its box, unmoved.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const bring = (id: string, box: Box): Problem.Edit => ({ op: "add", path: `/targets/${keyOf(id)}`, value: { box, ...REST } })

/**
 * A target's mark, posed: its box scaled each way about its middle, moved and turned there.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const targetMark = (id: string, posed: Posed): Mark => {
  const { box } = posed
  const [w, h] = [box.width * Math.max(0, posed.sx), box.height * Math.max(0, posed.sy)]
  const middle = { x: box.x + box.width / 2 + posed.dx, y: box.y + box.height / 2 + posed.dy }
  return {
    id,
    role: "node",
    of: [],
    shape: { type: "box", x: middle.x - w / 2, y: middle.y - h / 2, width: w, height: h, radius: 6 * Math.max(0, Math.min(posed.sx, posed.sy)) },
    fill: "#cfe3f3",
    stroke: "#2c5d87",
    strokeWidth: 2,
    ...(posed.turn === 0 ? {} : { turn: { angle: posed.turn, x: middle.x, y: middle.y } })
  }
}

/**
 * A target's pose at a time as a page's element takes it, about the middle of its box.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const targetPose = (id: string, posed: Posed, t: number): P.TargetPose => ({
  t,
  target: id,
  dx: posed.dx,
  dy: posed.dy,
  sx: posed.sx,
  sy: posed.sy,
  rotate: posed.turn,
  origin: P.middleOf(posed.box)
})

const ACCENTS: ReadonlySet<string> = new Set(["burst", "dust", "speed", "word", "postmark", "ink", "select"])

/** A spark's age at a clock, and its life, in milliseconds: a spark with no life is drawn grown, as a mark left. */
const lifeOf = (spark: Spark, clock: number): Readonly<{ age: number; life: number }> | undefined => {
  const age = clock - spark.t
  if (age < 0) return undefined
  if (spark.life === undefined) return { age: 1000, life: 1000 }
  return age < spark.life ? { age, life: spark.life } : undefined
}

/**
 * The frame of the kit a state draws: the box where it stands, on its floor, what it touches posed, what it holds, the
 * accents alive at its clock with their ages, the picture shaken by each shake alive, the afterimages while a trail
 * lives, and the emote alive over it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const frameOf = (state: State): P.Frame => {
  const t = state.clock / 1000
  const accents: Array<P.Accent> = []
  const shake = { x: 0, y: 0 }
  const kick = { x: 0, y: 0 }
  let trail = 0
  let emote: P.Frame["emote"]
  for (const spark of state.sparks) {
    const lived = lifeOf(spark, state.clock)
    if (lived === undefined) continue
    const u = lived.age / Math.max(1, lived.life)
    if (ACCENTS.has(spark.kind))
      accents.push({
        kind: spark.kind as Act.Kind,
        at: spark.at ?? { x: state.place.x, y: state.place.y },
        age: lived.age / 1000,
        life: lived.life / 1000,
        size: spark.size ?? 0,
        ...(spark.angle === undefined ? {} : { angle: spark.angle }),
        ...(spark.text === undefined ? {} : { text: spark.text }),
        ...(spark.box === undefined ? {} : { box: spark.box })
      })
    // A hit's shake, as the act kit's freeze shakes: side to side and up and down, dying away over its life; and the
    // box kicked off what it hit, out and back over the first seven tenths of it.
    else if (spark.kind === "shake") {
      shake.x += (spark.by ?? 2) * 0.5 * Math.sin(u * 3 * Math.PI) * (1 - u)
      shake.y += (spark.by ?? 2) * Math.sin(u * 2 * Math.PI) * (1 - u)
      const lift = Math.sin(Math.PI * Math.min(1, u * 1.4))
      kick.x += (spark.kick?.x ?? 0) * lift
      kick.y += (spark.kick?.y ?? 0) * lift
    } else if (spark.kind === "trail") trail = 1
    else if (emote === undefined && spark.emote !== undefined) emote = { kind: spark.emote, p: u, dur: lived.life / 1000 }
  }
  return {
    t,
    model: state.model,
    place: { ...state.place, x: state.place.x + kick.x, y: state.place.y + kick.y },
    floor: kick.y < -0.5 ? undefined : (state.floor ?? undefined),
    targets: Object.entries(state.targets).map(([id, posed]) => targetPose(id, posed, t)),
    accents,
    shake,
    held: state.held,
    emote,
    trail
  }
}

/**
 * A pure draw of a state for the engine's goals: each target under the box, and the box with what it holds, in a
 * style, for a scene of a size; no sparks, which no goal reads.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const drawOf = (options: Scene.Options) => (state: State): Picture => ({
  width: options.size.width,
  height: options.size.height,
  marks: [...Object.entries(state.targets).map(([id, posed]) => targetMark(id, posed)), ...Scene.frameMarks(frameOf(state.sparks.length === 0 ? state : { ...state, sparks: [] }), options)]
})

/**
 * A frame drawn from the state at a millisecond, as `Scene.draw` draws a move's: on the style's ground, each target
 * under the box, and the afterimages the state at 35 and 70 ms before leaves while a trail lives.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const pictureAt = (stateAt: (ms: number) => State, ms: number, options: Scene.Options): Picture => {
  const state = stateAt(ms)
  const frame = frameOf(state)
  const ghosts = frame.trail > 0 ? [frameOf(stateAt(ms - 35)), frameOf(stateAt(ms - 70))] : []
  return {
    width: options.size.width,
    height: options.size.height,
    marks: [
      { id: "scene.ground", role: "ground", of: [], shape: { type: "box", x: 0, y: 0, width: options.size.width, height: options.size.height }, fill: Scene.styleOf(options.style).ground },
      // What it touches shakes with the picture, as the kit's shake moves them.
      ...Object.entries(state.targets).map(([id, posed]) => targetMark(id, { ...posed, dx: posed.dx + frame.shake.x, dy: posed.dy + frame.shake.y })),
      ...Scene.frameMarks(frame, options, ghosts)
    ]
  }
}

/**
 * Two states part of the way: the models as the character blends them, the place's size by its logarithm, as a zoom,
 * and the rest number by number.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const mix = (a: State, b: State, p: number): State => {
  const { model: _a, place: pa, ...restA } = a
  const { model: _b, place: pb, ...restB } = b
  const scale = pa.scale > 0 && pb.scale > 0 ? pa.scale * (pb.scale / pa.scale) ** p : pa.scale + (pb.scale - pa.scale) * p
  return {
    ...Seek.lerp(restA, restB, p),
    model: Motion.mix(a.model, b.model, p),
    place: { x: pa.x + (pb.x - pa.x) * p, y: pa.y + (pb.y - pa.y) * p, scale }
  }
}

/**
 * Where a verb starts: the actor standing at a point, turned toward a way, its flaps shut, on its floor, the things
 * given at rest, nothing held and no sparks.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const startOf = (actor: P.Actor, at: Point, dir: number, targets: Readonly<Record<string, Box>> = {}): State => ({
  model: P.handless(Poses.apply(Poses.apply(P.facing(Poses.apply(Poses.apply(actor.model, "neutral"), "flaps-shut"), dir), "eyes-rest"), "smile")),
  place: { x: at.x, y: at.y, scale: actor.scale },
  floor: at.y,
  targets: Object.fromEntries(Object.entries(targets).map(([id, box]) => [id, { box, ...REST }])),
  held: [],
  sparks: [],
  clock: 0
})

/**
 * The engine's context for a verb's specs: where it starts, drawn in a style for a scene of a size, blended by `mix`,
 * its clock at `/clock`. The room is unbounded: no spec here reads it.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const contextOf = (start: State, options: Scene.Options): Seek.Context<State> => ({ start, draw: drawOf(options), room: { width: 1e5, height: 1e5 }, mix, clock: "/clock" })

// ---------------------------------------------------------------------------------------------- patches

const pointer = (key: string): string => `/model/${Rig.pathOf(key).join("/")}`

/**
 * Rig numbers by key as a patch of the state.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const set = (values: Readonly<Record<string, number>>): ReadonlyArray<Problem.Edit> =>
  Object.entries(values).map(([key, value]) => ({ op: "replace", path: pointer(key), value }))

/** Each number of a pose's layers, as the pose leaves it, as a patch. */
const posePatch = (base: Rig.Model, names: ReadonlyArray<string>, values: Readonly<Record<string, number>> = {}): ReadonlyArray<Problem.Edit> => {
  const posed = P.put(names.reduce((model, name) => Poses.apply(model, name), base), values)
  const layers = new Set<string>(names.flatMap((name): ReadonlyArray<string> => {
    const pose = Poses.POSES[name]
    return pose === undefined ? [] : pose.layer === "all" ? pose.mix.flatMap((each) => Poses.POSES[each]?.layer ?? []) : [pose.layer]
  }))
  const keys = Rig.POSE.filter((row) => layers.has(row.layer)).map((row) => row.key)
  return set(Object.fromEntries([...keys, ...Object.keys(values)].map((key) => [key, P.numberOf(posed, key)])))
}

// ---------------------------------------------------------------------------------------------- what trails

/**
 * How a figure's lighter parts trail its body, in every verb: the eyes lag its travel, so they swing on when it stops.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const EYES: ReadonlyArray<Seek.Follow> = [
  { path: "/model/eyes/gazeX", of: "/place/x", by: -0.00012, hz: 3.5, damping: 0.35, low: -1, high: 1 },
  { path: "/model/eyes/gazeY", of: "/place/y", by: -0.0004, hz: 3.5, damping: 0.35, low: -1, high: 1 }
]

/**
 * How the eyes trail a lean: they look back as he tips in, and swing on when the lean stops, as it does on a swallow's
 * touch.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const LEAN: ReadonlyArray<Seek.Follow> = [{ path: "/model/eyes/gazeX", of: "/model/body/tip", by: 0.02, hz: 3, damping: 0.3, low: -1, high: 1 }]

/**
 * How the flaps trail a body that travels with nothing in them: lifted open as it falls, shut as it rises, and
 * fluttering when it lands.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const FLAPS: ReadonlyArray<Seek.Follow> = [
  { path: "/model/flaps/left/open", of: "/place/y", by: 0.0012, hz: 3, damping: 0.25, low: 0, high: 1.6 },
  { path: "/model/flaps/right/open", of: "/place/y", by: 0.0012, hz: 3.3, damping: 0.25, low: 0, high: 1.6 }
]

/**
 * A figure at rest is never still: its squash breathes, a little, slowly.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const BREATH: NonNullable<Seek.Key["breathe"]> = { path: "/model/body/squash", by: 0.012, hz: 0.45 }

// ---------------------------------------------------------------------------------------------- the swallow

/** The faces the verbs make, as Moves.ts names them, each a patch of the eyes and the mouth. */
const faces = (base: Rig.Model) => ({
  determined: posePatch(base, ["eyes-cross", "mouth-rest"], { "mouth.open": 0.2, "mouth.wide": 0.6, "mouth.teeth": 1, "mouth.smile": -0.05 }),
  alarmed: posePatch(base, ["eyes-wide", "gasp"]),
  curious: posePatch(base, ["eyes-wide", "oh"], { "brows.left.raise": 0.6, "brows.right.raise": 0.2 }),
  yell: posePatch(base, ["eyes-wide", "mouth-rest"], { "mouth.open": 0.85, "mouth.round": 0.25, "mouth.smile": 0.3, "mouth.wide": 0.2 }),
  scrunch: posePatch(base, ["eyes-shut", "mouth-rest"], { "brows.angle": -0.6, "mouth.open": 0.1, "mouth.wide": 0.8, "mouth.teeth": 1, "mouth.smile": -0.2 }),
  glad: posePatch(base, ["eyes-rest", "grin"])
})

/**
 * The swallow as a spec: he hops to the item, leans in with his flaps creeping open, and on the touch his flaps close
 * on the item, each flap's drawn tip on its drawn box, at the stand, the lean and the opening the engine finds; then
 * the item is drawn into him and the flaps shut with a gulp, and he stands up full. `dir` is the way he faces, and
 * `base` the model the faces are patched from, so every key is a patch of numbers: the spec is JSON. `item` is the
 * target's id, `item` where it doesn't say; with its `box` the act brings it on, and without, the state it starts
 * from must hold it.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const swallow = (spec: Readonly<{ id: string; mark: number; dir: number; base: Rig.Model; item?: string | undefined; box?: Box | undefined }>): Seek.Act => {
  const { dir } = spec
  const face = faces(spec.base)
  const item = spec.item ?? "item"
  const upright = set({ "body.tip": 0, "body.spin": 0, "body.rack": 0, "body.squash": 1, "body.bulge": 0, "flaps.left.open": 0, "flaps.right.open": 0 })
  const wide = set({ "flaps.left.open": 1.9, "flaps.right.open": 1.9 })
  // Before the touch the item is where the page has it; the touch's state, which the keys before it are patched from, has it drawn up.
  const still = pose(item, REST)
  // The scrunch held after the gulp, the chip a bulge in him.
  const held = set({ "body.squash": 0.92, "body.bulge": 0.9 })
  // The touch: where he stands, how far he tips over his leading edge, how far each flap opens and how high the item
  // is drawn up to his mouth, found so the upper flap comes down on the item's top and the lower comes up to its
  // bottom, each read off the drawing. Tipped the way he faces, his left flap is the upper one facing right, and his
  // right flap facing left. Tried from two leans, lying over and half over; the nearer wins. He stands as `base` has
  // him, whatever pose the act starts from.
  const [upper, lower] = dir > 0 ? ["flap.left", "flap.right"] : ["flap.right", "flap.left"]
  const reached = ["/model/body/tip", "/model/flaps/left/open", "/model/flaps/right/open"]
  const reach = (tip: number): Seek.Spec => ({
    _tag: "Vary",
    paths: ["/place/x", ...reached, targetPath(item, "dx"), targetPath(item, "dy")],
    start: [null, tip, 1.2, 1.2, 0, -40],
    low: [-1e5, -1.6, 0, 0, -60, -240],
    high: [1e5, 1.6, 2.2, 2.2, 60, 0]
  })
  return {
    id: spec.id,
    mark: spec.mark,
    follow: [...EYES, ...LEAN],
    ...(spec.box === undefined ? {} : { enter: [bring(item, spec.box)] }),
    keys: [
      { at: -1250, base: "from", spec: { _tag: "Fixed", patch: [] } },
      // A crouch before the hop.
      { at: -1130, base: "from", spec: { _tag: "Fixed", patch: set({ "body.squash": 0.82 }) }, ease: "linear" },
      // Up and over to where the touch stands him, upright, and down with a squash.
      { at: -700, spec: { _tag: "Fixed", patch: [...upright, ...set({ "body.squash": 0.84 }), ...face.curious, ...still] }, ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.6, y2: 1 }, arc: { path: "/place/y", by: -0.45 * 80 } },
      { at: -580, spec: { _tag: "Fixed", patch: [...upright, ...set({ "body.rack": dir * 0.12 }), ...face.curious, ...still] }, ease: "cubic-out" },
      // The flaps creep open as he leans in, two-thirds of the way to the touch's lean.
      { at: -300, spec: { _tag: "Between", specs: [{ _tag: "Fixed", patch: [...wide, ...face.yell, ...still] }, { _tag: "Fixed", patch: [...upright, ...set({ "flaps.left.open": 0.9, "flaps.right.open": 0.9 }), ...face.curious, ...still] }], weights: [0.4, 0.6] }, ease: { kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 } },
      { at: -90, spec: { _tag: "Between", specs: [{ _tag: "Fixed", patch: [...wide, ...face.yell, ...still] }, { _tag: "Fixed", patch: [...upright, ...still] }], weights: [0.8, 0.2] }, ease: "linear" },
      // The touch: both flaps on the item, read off the drawing.
      {
        at: 0,
        base: "from",
        spec: { _tag: "During", patch: [...standBut(spec.base, reached), ...face.yell], spec: { _tag: "Closest", specs: [reach(-dir * 1.5), reach(-dir * 0.8)] } },
        goals: [
          { _tag: "Touch", part: upper, on: item, toward: { x: 0, y: 1 }, bite: 14, within: 1.5 },
          { _tag: "Touch", part: lower, on: item, toward: { x: 0, y: -1 }, bite: 14, within: 1.5 }
        ],
        ease: { kind: "bezier", x1: 0.5, y1: 0, x2: 1, y2: 1 },
        // The hit squashes him, and he rebounds through the gulp.
        settle: { path: "/model/body/squash", by: -0.06, hz: 3.5, decay: 5 }
      },
      // The gulp: the item drawn into him, small, his flaps half shut on it.
      {
        at: 150,
        spec: { _tag: "During", patch: [...set({ "flaps.left.open": 0.5, "flaps.right.open": 0.5 }), ...pose(item, { sx: 0.35, sy: 0.35 })], spec: { _tag: "Vary", paths: [targetPath(item, "dx"), targetPath(item, "dy")] } },
        goals: [{ _tag: "Reach", part: item, at: "body.inside" }],
        ease: { kind: "bezier", x1: 0.55, y1: 0, x2: 1, y2: 0.45 },
        // The item hits the inside: it arrives at speed.
        contact: true
      },
      // The beat after the gulp, timed in frames of film at 24 a second, about 42 ms each:
      // - his face screws up and his flaps shut on the chip over four, quick out of the hit and slowing into the
      //   scrunch, since in under one a face pops;
      // - the scrunch holds for six, a quarter second, long enough for a face to read;
      // - his face opens over six more, as he comes up.
      // He stands up slowly out of the lean, heavy with what went in, starting while his face is still screwed up;
      // he rocks back past upright as his face opens, and settles onto it. He starts breathing as he rocks back, so
      // he is breathing when he settles: a breath begun on the last key eases in from rest, and he crept first.
      { at: 320, base: "before", spec: { _tag: "Fixed", patch: [...set({ "flaps.left.open": 0, "flaps.right.open": 0, "body.squash": 0.9, "body.bulge": 0.6 }), ...face.scrunch, ...pose(item, { sx: 0, sy: 0 })] }, ease: { kind: "bezier", x1: 0.5, y1: 1, x2: 0.89, y2: 1 } },
      // Still screwed up, and 45% of the way up.
      { at: 570, base: "before", spec: { _tag: "Between", specs: [{ _tag: "Fixed", patch: held }, { _tag: "Fixed", patch: [...held, ...set({ "body.tip": 0 })] }], weights: [0.55, 0.45] }, ease: { kind: "bezier", x1: 0.55, y1: 0, x2: 0.75, y2: 0.75 } },
      { at: 820, base: "before", spec: { _tag: "Fixed", patch: [...upright, ...set({ "body.tip": dir * 0.1, "body.squash": 1.03, "body.bulge": 0.55 }), ...face.glad] }, ease: { kind: "bezier", x1: 0.45, y1: 0, x2: 0.5, y2: 1 }, breathe: BREATH },
      { at: 1030, base: "before", spec: { _tag: "Fixed", patch: [...upright, ...set({ "body.bulge": 0.35 }), ...face.glad] }, ease: "linear" }
    ]
  }
}

// ---------------------------------------------------------------------------------------------- the slam

/**
 * A number as the kit's keys move it, read `lag` ms late, as the kit's flaps follow its body two frames behind: its
 * value at each time it is keyed, in a line between them, the first's before and the last's after.
 */
const lagging = (points: ReadonlyArray<readonly [ms: number, value: number]>, lag = 67) => (ms: number): number => {
  const t = ms - lag
  const next = points.findIndex(([at]) => at > t)
  if (next === 0) return points[0]?.[1] ?? 0
  const [a, b] = [points[next - 1] ?? points[points.length - 1], points[next]]
  if (a === undefined || b === undefined) return a?.[1] ?? 0
  return a[1] + (b[1] - a[1]) * ((t - a[0]) / (b[0] - a[0]))
}

/** The box squashed as Moves.ts squashes it, as numbers by key: shorter, its panels bowed out by as much, its top edge sagging. */
const squashOf = (by: number): Readonly<Record<string, number>> => ({ "body.squash": by, "body.bulge": P.clamp((1 - by) * 3.2, 0, 1), "body.sag": P.clamp((1 - by) * 2.4, -0.6, 1) })

/** The box stretched tall as Moves.ts stretches it, its top edge bowed up a little, as numbers by key. */
const stretchOf = (by: number): Readonly<Record<string, number>> => ({ "body.squash": by, "body.bulge": 0, "body.sag": P.clamp(-(by - 1) * 1.6, -0.6, 0) })

/** The box squashed as Moves.ts squashes it, as a patch. */
const squashed = (by: number): ReadonlyArray<Problem.Edit> => set(squashOf(by))

/** The box stretched tall as Moves.ts stretches it, as a patch. */
const stretched = (by: number): ReadonlyArray<Problem.Edit> => set(stretchOf(by))

/** Numbers of the state outside the model, by pointer, as a patch. */
const put = (values: Readonly<Record<string, number | null>>): ReadonlyArray<Problem.Edit> => Object.entries(values).map(([path, value]) => ({ op: "replace", path, value }))

/** Sparks brought on as an act starts, for its `enter`: each added after the sparks the state has. */
const spark = (sparks: ReadonlyArray<Spark>): ReadonlyArray<Problem.Edit> => sparks.map((value) => ({ op: "add", path: "/sparks/-", value }))

/**
 * His model as a verb stands him, in place of the one the act starts from: on a key based on that start, so his first
 * frame is the model he is planned from and the verb's own pose eases out of it.
 */
const stand = (model: Rig.Model): ReadonlyArray<Problem.Edit> => [{ op: "replace", path: "/model", value: model }]

/**
 * `stand`, but for the numbers a key searches for: a `During` patch changes every state its spec tries, so a whole
 * model put there would undo the search. Only the parts holding a searched number are opened up.
 */
const standBut = (model: Rig.Model, searched: ReadonlyArray<string>): ReadonlyArray<Problem.Edit> => {
  const edits: Array<Problem.Edit> = []
  const walk = (value: Extract<Problem.Edit, { op: "replace" }>["value"], at: string): void => {
    if (searched.includes(at)) return
    if (typeof value === "object" && value !== null && searched.some((path) => path.startsWith(`${at}/`))) for (const [key, inner] of Object.entries(value)) walk(inner, `${at}/${key}`)
    else edits.push({ op: "replace", path: at, value })
  }
  walk(model, "/model")
  return edits
}

/** Both flaps open by as much. */
const flaps = (open: number): ReadonlyArray<Problem.Edit> => set({ "flaps.left.open": open, "flaps.right.open": open })

/** The kit's time in the air from one point to another, in ms: longer as it is farther, at his size and tempo. */
const airOf = (U: number, time: number, from: Point, to: Point): number => P.clamp(0.34 + Math.hypot(to.x - from.x, to.y - from.y) / (10 * U), 0.38, 0.8) * Math.sqrt(time) * 1000

/** The kit's flaps through a leap, in ms from the landing: flared at the launch, folded at the top, spread before the landing. */
const leapFlaps = (air: number): ReadonlyArray<readonly [number, number]> => [[-air, 0], [-air + 33, 1.5], [-air * 0.55, 1.5], [-air * 0.25, 0.5], [-air * 0.22, 0.5], [-air * 0.04, 1.3], [-1, 1.3]]

/**
 * The kit's leap as keys, the hop's and the slam's, in ms from the landing, from the crouch's start to a frame before
 * it: a crouch of `crouch` ms, slow and lower each frame, the flaps folded; a launch at once, stretched, held to the
 * top; the arc to `to`, across at one speed and up `height` over the line, keyed at its top and either side so the
 * speed carried through them keeps to it; tucked at the top and spread before the landing. `flapsAt` is the flaps by
 * the ms, `sizeAt` his size at a point of the arc where it changes, and `look` turns his eyes on where he lands.
 */
const leap = (spec: Readonly<{
  base: Rig.Model
  scale: number
  dir: number
  from: Point
  to: Point
  crouch: number
  air: number
  height: number
  flapsAt: (ms: number) => ReadonlyArray<Problem.Edit>
  /** How soon the launch goes all out, the ease's first handle: 0.3 where it doesn't say. */
  launch?: number | undefined
  sizeAt?: ((at: Point) => number) | undefined
  look?: boolean | undefined
}>): ReadonlyArray<Seek.Key> => {
  const { air, base, dir, from, height, to, flapsAt } = spec
  const face = faces(base)
  const airAt = (u: number): Point => ({ x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u - height * 4 * u * (1 - u) })
  const apex = P.clamp((1 - (to.y - from.y) / (4 * height)) / 2, 0.2, 0.7)
  // His eyes on where he lands, from where he is in the air.
  const eyes = Layout.eyesAt(base)
  const foot = Layout.footAt(base)
  const gazeAt = (at: Point): ReadonlyArray<Problem.Edit> => {
    if (spec.look !== true) return []
    const d = { x: to.x - (at.x + (eyes.x - foot.x) * spec.scale), y: at.y + (eyes.y - foot.y) * spec.scale - to.y }
    const far = Math.max(Math.hypot(d.x, d.y), 60 * base.body.size * spec.scale, 1e-6)
    return set({ "eyes.gazeX": P.clamp(d.x / far, -1, 1), "eyes.gazeY": P.clamp(d.y / far, -1, 1) })
  }
  const flying = (u: number, patch: ReadonlyArray<Problem.Edit>): Seek.Spec => {
    const at = airAt(u)
    return { _tag: "Fixed", patch: [...stand(base), ...patch, ...gazeAt(at), ...put({ "/place/x": at.x, "/place/y": at.y, ...(spec.sizeAt === undefined ? {} : { "/place/scale": spec.sizeAt(at) }), "/floor": null })] }
  }
  const rack = (by: number) => set({ "body.rack": by })
  const launch = [...face.alarmed, ...stretched(1.22), ...rack(dir * 0.12)]
  const tuck = [...face.glad, ...stretched(1.04), ...rack(dir * 0.22)]
  const spread = [...face.curious, ...stretched(1.12), ...rack(-dir * 0.05)]
  // How far into the tuck he is at the top, as the kit's tuck eases from 45% of the air to 75%.
  const tucking = P.smooth(P.clamp((apex - 0.45) / 0.3, 0, 1))
  const uL = Math.min(0.2, 33 / air)
  const flare = 100 / air
  const at = (ms: number, u: number, patch: ReadonlyArray<Problem.Edit>): Seek.Key => ({ at: ms, base: "from", spec: flying(u, [...patch, ...flapsAt(ms)]), ease: "linear" })
  return [
    { at: -air - spec.crouch, base: "from", spec: { _tag: "Fixed", patch: [] } },
    // The crouch, the flaps folded, his eyes finding where he lands.
    { at: -air, base: "from", spec: { _tag: "Fixed", patch: [...stand(base), ...face.determined, ...squashed(0.8), ...rack(-dir * 0.08), ...flapsAt(-air), ...gazeAt(from)] }, ease: { kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 }, contact: true },
    { ...at(-air + air * uL, uL, launch), ease: { kind: "bezier", x1: spec.launch ?? 0.3, y1: 0.6, x2: 0.6, y2: 1 } },
    // The flaps flared two frames after him.
    ...(flare < apex - 0.05 ? [at(-air + air * flare, flare, launch)] : []),
    {
      at: -air * (1 - apex),
      base: "from",
      spec: { _tag: "Between", specs: [flying(apex, launch), flying(apex, tuck)].map((each) => ({ _tag: "During", patch: flapsAt(-air * (1 - apex)), spec: each })), weights: [1 - tucking, tucking] },
      ease: "linear"
    },
    at(-air * 0.25, 0.75, tuck),
    at(-air * 0.04, 0.96, spread),
    // His look swings down onto where he lands as he comes in over it, a frame before, where the key before isn't later.
    ...(spec.look === true && air * 0.04 > 17 ? [at(-17, 1 - 17 / air, spread)] : []),
    // Spread until the landing, which comes on the contact frame, in one frame, with nothing between.
    { ...at(-1, 1, spread), contact: true }
  ]
}

/**
 * The slam as a spec, the kit's press with the box as the stamp: a crouch, slow and lower each frame; a launch at once
 * and an arc over onto the target, at one speed across and the kit's height over the line; on the touch his drawn
 * bottom on its drawn top, squashed under him, where the engine finds him standing; the whole picture held a tenth of
 * a second and shaken, the box kicked up off it; the flaps slapping shut; and he rides the target up as it springs
 * back, recovers in two beats and rocks to rest standing on it. Its beats are the kit's own, from how far he goes at
 * his `scale` and `mood`, and its sparks the kit's: peanuts as he leaves and lands, a burst, a postmark ring left on
 * the target and a word. `target` is the id of what he lands on, brought on at rest with its `box`; `at` is where his
 * bottom lands on it at rest, the middle of its top where it doesn't say. `base` is the model he stands as.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const slam = (spec: Readonly<{
  id: string
  mark: number
  dir: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  target: string
  box: Box
  at?: Point | undefined
  word?: string | undefined
}>): Seek.Act => {
  const { base, box, dir, from, mark, target } = spec
  const face = faces(base)
  const actor = { model: base, scale: spec.scale }
  const U = P.unitOf(actor)
  const tempo = P.TEMPO[spec.mood ?? "calm"]
  const L = spec.at ?? { x: box.x + box.width / 2, y: box.y }
  // The kit's beats, in ms: a crouch of a third of a second, the air as long as the way is far, and a tenth held on the hit.
  const crouch = 330 * tempo.time
  const air = airOf(U, tempo.time, from, L)
  const hold = 100
  const height = (0.8 * U + Math.max(0, from.y - L.y) * 0.3) * tempo.lift
  // The target squashed by `k` about its bottom's middle, as the kit's press squashes it, and where `at` is on it then.
  const origin = { x: box.x + box.width / 2, y: box.y + box.height }
  const squashOf = (k: number) => ({ sx: 1 + 0.12 * k, sy: 1 - 0.28 * k })
  const posedBy = (k: number): ReadonlyArray<Problem.Edit> => {
    const { sx, sy } = squashOf(k)
    return pose(target, { dx: 0, dy: (box.height / 2) * (1 - sy), sx, sy })
  }
  const topAt = (k: number): Point => ({ x: origin.x + (L.x - origin.x) * squashOf(k).sx, y: origin.y + (L.y - origin.y) * squashOf(k).sy })
  // How far the press is from 0 to 1 a time after the hit, its hold over: held a beat, then sprung back past rest.
  const kAt = (ms: number): number => P.press(Math.max(0, ms - hold) / 1000, 0.12)
  const land = topAt(1)
  // On the target after the hit: the stand found again as it springs back, so his drawn bottom rides its drawn top.
  const touch: Seek.Goal = { _tag: "Touch", part: "body", on: target, toward: { x: 0, y: 1 }, bite: 12, within: 1 }
  const riding = (ms: number, patch: ReadonlyArray<Problem.Edit>): Pick<Seek.Key, "spec" | "goals"> => ({
    spec: { _tag: "During", patch: [...patch, ...posedBy(kAt(ms)), ...put({ "/floor": topAt(kAt(ms)).y })], spec: { _tag: "Vary", paths: ["/place/y"] } },
    goals: [touch]
  })
  // The flaps, two frames behind the body, as the kit's lag has them: as they leap, then flung open on the hit and
  // slapped shut, and a little open as he stands; held with all else through the hit's hold.
  const own = (ms: number): number => (ms <= 0 ? ms : Math.max(0, ms - hold))
  const flapsOf = lagging([...leapFlaps(air), [0, 1.4], [40, 1.4], [80, 0], [460 * tempo.time, 0], [460 * tempo.time + 120, 0.5]])
  const flapsAt = (ms: number) => flaps(flapsOf(own(ms)))
  const word = spec.word ?? "THUMP!"
  const size = Math.min(box.height * 0.8, 1.1 * U)
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const landed = P.put(base, { "body.squash": 0.68, "body.bulge": 1, "body.sag": 0.77 })
  const squat = hold + 160 * tempo.time
  const flung = hold + 40 + 67
  const shut = Math.min(hold + 80 + 67, squat)
  const length = hold + 750 * tempo.time
  return {
    id: spec.id,
    mark,
    // The act holds as long as the kit's slam, the postmark's life, so the next act starts where the kit's did.
    hold: length,
    follow: [...EYES],
    enter: [
      bring(target, box),
      ...spark([
        { kind: "dust", t: mark - air, life: 450, at: from, size: 0.6 * U },
        { kind: "trail", t: mark - air, life: air },
        { kind: "burst", t: mark, life: 300 + hold, at: L, size: 1.5 * U },
        { kind: "postmark", t: mark, life: length, at: middle, size },
        { kind: "postmark", t: mark + length, at: middle, size },
        { kind: "dust", t: mark, life: 450, at: L, size: 1.2 * U },
        { kind: "word", t: mark, life: 700, at: { x: Moves.besideX(actor, landed, L.x, -dir, 0.6 * U, word), y: L.y - 0.9 * U }, size: 0.6 * U, text: word },
        { kind: "shake", t: mark, life: hold, by: 2, kick: { x: 0, y: -0.06 * U } }
      ])
    ],
    keys: [
      // The kit's leap onto where he lands on the target at rest, his eyes on it; the target squashes on the contact
      // frame, and he goes down with it.
      ...leap({ base, scale: spec.scale, dir, from, to: L, crouch, air, height, flapsAt, look: true }),
      // The hit: his bottom on its top, both squashed, read off the drawing.
      {
        at: 0,
        base: "from",
        spec: { _tag: "During", patch: [...stand(base), ...face.yell, ...squashed(0.68), ...flapsAt(0), ...posedBy(1), ...put({ "/floor": land.y })], spec: { _tag: "Vary", paths: ["/place/x", "/place/y"], start: [land.x, land.y] } },
        goals: [touch],
        // The snap onto it, fast out of the spread, as the kit's snap arrives.
        ease: "cubic-out"
      },
      // The hold, his shake's spark kicking him up off it and back.
      { at: hold, base: "main", spec: { _tag: "Fixed", patch: [] }, ease: "linear" },
      // Squashed until he starts up, the flaps flung open and slapped shut; up tall out of it, down a little, and standing
      // with the flaps a little open, rocking to rest: each where the kit's key arrives, its start by his tempo and its
      // time not.
      ...(flung < shut ? [{ at: flung, base: "before" as const, ...riding(flung, flapsAt(flung)) }] : []),
      { at: shut, base: "before", ...riding(shut, flapsAt(shut)), ease: "cubic-out" },
      ...(squat > shut ? [{ at: squat, base: "before" as const, ...riding(squat, flapsAt(squat)) }] : []),
      // Up out of the squat, its speed built over two or three frames as the kit's is, where a snap leaves at its top.
      { at: squat + 100, base: "before", ...riding(squat + 100, [...face.glad, ...stretched(1.14), ...flapsAt(squat + 100)]), ease: { kind: "bezier", x1: 0.4, y1: 0, x2: 0.3, y2: 1 } },
      { at: hold + 320 * tempo.time + 80, base: "before", ...riding(hold + 320 * tempo.time + 80, [...face.glad, ...squashed(0.93), ...flapsAt(hold + 320 * tempo.time + 80)]), ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.6, y2: 1 } },
      {
        at: hold + 460 * tempo.time + 120,
        base: "before",
        ...riding(hold + 460 * tempo.time + 120, [...face.glad, ...set({ "body.squash": 1, "body.bulge": 0, "body.sag": 0 }), ...flapsAt(hold + 460 * tempo.time + 120)]),
        ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.6, y2: 1 },
        settle: { path: "/model/body/tip", by: -dir * 0.06, hz: 3.1, decay: 6.9 },
        breathe: BREATH
      }
    ]
  }
}

// ---------------------------------------------------------------------------------------------- the hop onto

/**
 * A hop up onto something, as a spec, either of two ways. Given only what it lands `on`, the box or the id of a mark
 * that draws it: a crouch, a jump in an arc, and on the landing his drawn bottom on its drawn top, at least `bite`
 * pixels of it under him, where the engine finds him standing; then the squash of the landing and a rock as he
 * settles, what onsite's Parcel does when an offer shows, on the offer's card. Given a `Hop`, where he leaves from
 * and the point his bottom lands on, the kit's hop at its own beats.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const hopOnto = (spec: Readonly<{ id: string; mark: number; on: Box | string; dir?: number | undefined; bite?: number | undefined; height?: number | undefined }> | Hop): Seek.Act => {
  if ("from" in spec) return kitHop(spec)
  const dir = spec.dir ?? 1
  return {
    id: spec.id,
    mark: spec.mark,
    follow: [...EYES, ...FLAPS],
    keys: [
      { at: -650, base: "from", spec: { _tag: "Fixed", patch: [] } },
      // The crouch.
      { at: -480, base: "from", spec: { _tag: "Fixed", patch: set({ "body.squash": 0.8, "body.rack": 0 }) }, ease: "cubic-out" },
      // Up and over, stretched, to where his bottom is on its top: the stand found by reading the drawing.
      {
        at: 0,
        base: "from",
        spec: { _tag: "During", patch: set({ "body.squash": 1, "body.rack": 0 }), spec: { _tag: "Vary", paths: ["/place/x", "/place/y"] } },
        goals: [{ _tag: "Touch", part: "body", on: spec.on, toward: { x: 0, y: 1 }, bite: spec.bite ?? 24, within: 1 }],
        ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.7, y2: 1 },
        arc: { path: "/place/y", by: -(spec.height ?? 90) }
      },
      // The landing's squash, and standing up with a rock.
      { at: 110, spec: { _tag: "Fixed", patch: set({ "body.squash": 0.84 }) }, ease: "cubic-out" },
      { at: 420, spec: { _tag: "Fixed", patch: set({ "body.squash": 1 }) }, ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.6, y2: 1 }, settle: { path: "/model/body/rack", by: -dir * 0.05, hz: 2.4, decay: 5 }, breathe: BREATH }
    ]
  }
}

/**
 * The kit's hop, Moves.hop, as `hopOnto` takes it: from `from` to the point his bottom lands on, `to`, the kit's leap
 * there `height` over the line where it says; the landing flatter than the crouch on the contact frame, and two beats
 * back up, tall and a little short, as he rocks to rest; his size from the first of `scales` to the second by its
 * logarithm as his feet cross, as the studio eases it; peanuts as he leaves and lands. `base` is the model he stands
 * as, at `scale` and `mood`, which time it.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export type Hop = Readonly<{
  id: string
  mark: number
  from: Point
  to: Point
  base: Rig.Model
  scale: number
  scales?: readonly [number, number] | undefined
  mood?: P.Mood | undefined
  height?: number | undefined
}>

const kitHop = (spec: Hop): Seek.Act => {
  const { base, from, mark, to } = spec
  const dir = to.x >= from.x ? 1 : -1
  const U = P.unitOf({ model: base, scale: spec.scale })
  const tempo = P.TEMPO[spec.mood ?? "calm"]
  const T = tempo.time
  const air = airOf(U, T, from, to)
  const height = (spec.height ?? 0.9 * U) * tempo.lift + Math.max(0, from.y - to.y) * 0.4
  // His size by how far his feet have crossed, from 0 to 1, by its logarithm, as the studio eases it.
  const [a, b] = spec.scales ?? [spec.scale, spec.scale]
  const far = Math.max(1e-6, (to.x - from.x) ** 2 + (to.y - from.y) ** 2)
  const sizeAt = (at: Point): number => a * (b / a) ** P.clamp(((at.x - from.x) * (to.x - from.x) + (at.y - from.y) * (to.y - from.y)) / far, 0, 1)
  // The flaps two frames behind the body: as they leap, a little open on the landing, and shut as he stands.
  const flapsOf = lagging([...leapFlaps(air), [0, 0.2], [100 * T, 0.2], [100 * T + 100, 0]])
  const flapsAt = (ms: number) => flaps(flapsOf(ms))
  const standing = (ms: number, patch: ReadonlyArray<Problem.Edit>): Seek.Key => ({ at: ms, base: "before", spec: { _tag: "Fixed", patch: [...patch, ...flapsAt(ms)] } })
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: spark([
      { kind: "dust", t: mark - air, life: 450, at: from, size: 0.6 * U },
      { kind: "trail", t: mark - air, life: air },
      { kind: "dust", t: mark, life: 450, at: to, size: 0.9 * U }
    ]),
    keys: [
      // The launch all out a little sooner than the slam's, and sooner yet at a calm tempo, as the measures read the kit's.
      ...leap({ base, scale: a, dir, from, to, crouch: 300 * T, air, height, flapsAt, launch: T >= 1 ? 0.1 : 0.2, ...(a === b ? {} : { sizeAt }) }),
      // The landing on the contact frame, flatter than the crouch.
      {
        at: 0,
        base: "from",
        spec: { _tag: "Fixed", patch: [...stand(base), ...squashed(0.72), ...flapsAt(0), ...put({ "/place/x": to.x, "/place/y": to.y, "/place/scale": b, "/floor": to.y })] },
        ease: "cubic-out",
        contact: true
      },
      // Squashed until he starts up; up tall, down a little, and standing, rocking to rest: each where the kit's key
      // arrives, its start by his tempo and its time not.
      // Never dead still in the squash: it gives a little more as he holds it, as the kit's breath moves him; the flaps
      // shut to the landing's two frames after it.
      standing(67, set({ "body.squash": 0.72 + (0.005 * 67) / (100 * T) })),
      standing(100 * T, set({ "body.squash": 0.725 })),
      { ...standing(100 * T + 100, stretched(1.1)), ease: "cubic-out" },
      { ...standing(220 * T + 80, squashed(0.95)), ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.6, y2: 1 }, settle: { path: "/model/body/tip", by: -dir * 0.07, hz: 3.1, decay: 6.9 } },
      { ...standing(320 * T + 100, set({ "body.squash": 1, "body.bulge": 0, "body.sag": 0 })), ease: { kind: "bezier", x1: 0.3, y1: 0, x2: 0.6, y2: 1 }, breathe: BREATH }
    ]
  }
}

// ---------------------------------------------------------------------------------------------- the shove

/** The kit's strain: eyes screwed shut, teeth gritted under brows pulled down hard. */
const strainOf = (base: Rig.Model): ReadonlyArray<Problem.Edit> =>
  posePatch(base, ["eyes-shut", "mouth-rest"], { "brows.angle": -0.7, "mouth.open": 0.3, "mouth.wide": 0.9, "mouth.teeth": 1, "mouth.smile": -0.3 })

/** A step of the way to a spot: when, in the kit's seconds, where he stands, the rig numbers it changes, and whether he is in the air or leaves or lands. */
type Step = Readonly<{ t: number; at: Point; values: Readonly<Record<string, number>>; air?: boolean; contact?: boolean }>

/**
 * The kit's way to the spot a verb acts from, Moves.ts's `approach`, as steps in its seconds: none when he is there;
 * a scoot when it is near and on his floor, each cycle keyed where its base and its top start, turn and stop, the rack
 * the gap between them; a quick hop when it is far, a short crouch, an arc a third of a unit over the higher end, and
 * a squash as he lands. `ready` is when he is there, at `end`.
 */
const approach = (actor: P.Actor, from: Point, to: Point): Readonly<{ ready: number; end: Point; steps: ReadonlyArray<Step>; sparks: ReadonlyArray<Spark> }> => {
  const U = P.unitOf(actor)
  const w = actor.model.body.w * U
  const tempo = P.tempoOf(actor)
  const far = Math.hypot(to.x - from.x, to.y - from.y)
  if (far < 1) return { ready: 0.05, end: from, steps: [], sparks: [] }
  if (far < 1.4 * w && Math.abs(to.y - from.y) < 1) {
    const dir = to.x >= from.x ? 1 : -1
    const count = Math.max(1, Math.ceil(far / (0.42 * w)))
    const step = far / count
    const [t0, cycle] = [0.1, 0.36 * tempo.time]
    const steps = Array.from({ length: count }, (_, k) =>
      [0.25, 0.45, 0.5, 0.6, 0.75, 0.9, 1].map((f): Step => {
        const base = step * (k + P.smooth(P.span(f, 0, 0.5)))
        const top = step * (k + Motion.backOut(P.span(f, 0.45, 1), 0.12))
        return { t: t0 + (k + f) * cycle, at: { x: from.x + dir * base, y: from.y }, values: { "body.rack": P.clamp((dir * (top - base)) / w, -0.6, 0.6) } }
      })
    )
    return { ready: t0 + count * cycle, end: to, steps: [{ t: t0, at: from, values: {} }, ...steps.flat()], sparks: [] }
  }
  const air = P.clamp(0.24 + far / (12 * U), 0.28, 0.5) * Math.sqrt(tempo.time)
  const t0 = 0.12
  const arc = (0.45 * U + Math.max(0, from.y - to.y) * 0.5) * tempo.lift
  return {
    ready: t0 + air + 0.12,
    end: to,
    steps: [
      { t: t0 / 2, at: from, values: squashOf(0.82) },
      { t: t0, at: from, values: {}, contact: true },
      { t: t0 + air / 2, at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - arc }, values: { "body.squash": 1.1, "body.bulge": 0, "body.sag": -0.16, "flaps.left.open": 1.1, "flaps.right.open": 1.1 }, air: true },
      { t: t0 + air, at: to, values: {}, contact: true },
      { t: t0 + air + 0.06, at: to, values: squashOf(0.8) },
      { t: t0 + air + 0.12, at: to, values: {} }
    ],
    sparks: [{ kind: "dust", t: t0 + air, life: 0.45, at: to, size: 0.5 * U }]
  }
}

/**
 * The kit's shove, Moves.shove, as a spec: he gets to a spot a little short of what he pushes, by the kit's scoot or
 * quick hop; sets himself, determined, and leans in, faster as he comes, until on the touch his face is on its near
 * side, read off the drawing, squashed into it as it squeezes; the whole picture held a frame and shaken; then he
 * shoves it `by` across in heaves, each a strain in over his leading edge as it slides and a breath back, his face kept
 * on it by the engine at every beat, sweating; and he steps back to his spot, glad, and rocks to rest. His eyes are on
 * its far side until the last heave is done. Its beats and sparks are the kit's: a burst on the touch and peanuts
 * kicked back on each heave. `target` is the id of what he pushes, brought on at rest with its `box`; `base` is the
 * model he stands as, at `scale` and `mood`, on `floor`, his own where it doesn't say.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const shove = (spec: Readonly<{
  id: string
  mark: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  target: string
  box: Box
  by: number
  floor?: number | undefined
}>): Seek.Act => {
  const { base, box, by, from, mark, target } = spec
  const dir = by >= 0 ? 1 : -1
  const actor: P.Actor = { model: base, scale: spec.scale, ...(spec.mood === undefined ? {} : { mood: spec.mood }) }
  const U = P.unitOf(actor)
  const T = P.tempoOf(actor).time
  const ground = spec.floor ?? from.y
  const face = faces(base)
  const middle = P.middleOf(box)
  const near = { x: dir > 0 ? box.x : box.x + box.width, y: middle.y }
  const far = { x: dir > 0 ? box.x + box.width : box.x, y: middle.y }
  const toward = Moves.towardHeight(actor, dir, ground, near.y)
  // The belly leads, bowed out by the push, never the top over what it pushes.
  const leaning = { "body.rack": -dir * 0.04, ...squashOf(0.9) }
  const way = approach(actor, from, Moves.spotFor(actor, P.put(base, leaning), "face", toward, near, ground, 0.3 * U))
  const count = Math.max(1, Math.ceil(Math.abs(by) / (0.7 * U)))
  // The kit's beats, in its seconds: set, the touch, the first heave, and the last heave's beat done.
  const tl = way.ready + 0.05
  const tc = tl + 0.36 * T
  const beat = 0.46 * T
  const t1 = tc + 0.16
  const tr = t1 + count * beat
  // Back on his spot a quarter second after he lets go, and rocking at the kit's beat by his tempo, but never before.
  const back = tr + 0.25
  const rocks = Math.max(back, tr + 0.3 * T)
  const hold = 67
  // A kit time as ms from the touch, the hold added after it.
  const ms = (t: number): number => (t - tc) * 1000 + (t > tc + 1e-9 ? hold : 0)
  // How far it has gone, each heave a smooth share of the way, knocked as the last one stops; and how it is squeezed,
  // by the touch's press and a little more in each heave; about its far side, as the kit poses it.
  const tugged = (t: number): number => Array.from({ length: count }, (_, i) => P.smooth(P.span(t, t1 + i * beat, t1 + (i + 0.45) * beat))).reduce((sum, each) => sum + each, 0) / count
  const squeeze = (t: number): number => 0.05 * P.press(t - tc, 0.06) + (t > t1 && t < tr ? 0.025 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - t1) % beat) / (0.45 * beat))) : 0)
  const posedAt = (t: number) => {
    const [dx, k] = t < tc ? [0, 0] : [by * tugged(t) + dir * 0.03 * U * P.knock(t - tr + 0.55 * beat), squeeze(t)]
    const [sx, sy] = [1 - k, 1 + 0.4 * k]
    return { near: { x: far.x + (near.x - far.x) * sx + dx, y: near.y }, far: { x: far.x + dx, y: far.y }, patch: pose(target, { dx: dx + (middle.x - far.x) * (sx - 1), dy: 0, sx, sy }) }
  }
  // His eyes on its far side from where he stands in a pose, as the kit's look has them until the last heave is done.
  const lookOf = (values: Readonly<Record<string, number>>, at: Point, t: number): ReadonlyArray<Problem.Edit> => {
    if (t > tr + 1e-9) return []
    const model = P.put(base, values)
    const anchor = P.anchorOf(model)
    const point = posedAt(t).far
    const { gazeX, gazeY } = Motion.lookAt(model, { x: anchor.x + (point.x - at.x) / spec.scale, y: anchor.y + (point.y - at.y) / spec.scale }).eyes
    return set({ "eyes.gazeX": gazeX, "eyes.gazeY": gazeY })
  }
  // Where the kit's pin stands him in a pose, his face on its near side.
  const pinned = (values: Readonly<Record<string, number>>, t: number): Point => {
    const model = P.put(base, values)
    return { x: posedAt(t).near.x - (P.touchOn(model, "face", toward).x - P.anchorOf(model).x) * spec.scale, y: ground }
  }
  // What the way to the spot sets, out of the model he is planned from: his stand, face and look fold in by smoothstep
  // until he sets himself, across the way's keys, so nothing comes to rest on its first. Over the kit's join of a tenth
  // of a second a flap up folds so fast that it stops dead there.
  const setting = tl + 0.16
  const standing = (t: number, at: Point, values: Readonly<Record<string, number>>, faced: ReadonlyArray<Problem.Edit>, extra: ReadonlyArray<Problem.Edit> = []): Seek.Key => {
    const where = [...posedAt(t).patch, ...put({ "/place/x": at.x, "/place/y": at.y }), ...extra]
    const full: Seek.Spec = { _tag: "Fixed", patch: [...stand(base), ...set(values), ...faced, ...lookOf(values, at, t), ...where] }
    const joined = P.smooth(P.clamp(t / setting, 0, 1))
    return { at: ms(t), base: "from", spec: joined >= 1 ? full : { _tag: "Between", specs: [{ _tag: "Fixed", patch: [...set(values), ...where] }, full], weights: [1 - joined, joined] } }
  }
  // Pushing: his face on its near side where it is then, the stand found by reading the drawing.
  const touch: Seek.Goal = { _tag: "Touch", part: "body", on: target, toward: { x: dir, y: 0 }, within: 1 }
  const pushing = (t: number, values: Readonly<Record<string, number>>, faced: ReadonlyArray<Problem.Edit>): Seek.Key => {
    const at = pinned(values, t)
    return {
      at: ms(t),
      base: "from",
      spec: { _tag: "During", patch: [...stand(base), ...set(values), ...faced, ...lookOf(values, at, t), ...posedAt(t).patch], spec: { _tag: "Vary", paths: ["/place/x"], start: [at.x] } },
      goals: [touch]
    }
  }
  // Leaning in from the spot, the kit's pin taking him over by the square of the time, so he comes on faster to the
  // touch: that share of the way from the spot to where the touch stands him.
  const braced = { "body.rack": -dir * 0.12 }
  const lean = (t: number): Seek.Spec => {
    const w = P.fall(P.span(t, tl, tc))
    const patch = [...stand(base), ...set(braced), ...face.determined, ...lookOf(braced, { x: way.end.x + (pinned(braced, t).x - way.end.x) * w, y: ground }, t), ...pose(target, REST)]
    return { _tag: "Between", specs: [{ _tag: "Fixed", patch: [...patch, ...put({ "/place/x": way.end.x })] }, { _tag: "Fixed", patch }], weights: [1 - w, w] }
  }
  // The square's ease from where the set has arrived to the touch: its slope at each end, over a share of the way.
  const a = 0.16 / (0.36 * T)
  const strain = { "body.rack": -dir * 0.08, ...squashOf(0.86) }
  const breath = { "body.rack": dir * 0.03, ...squashOf(0.95) }
  // A key with a touch is a contact, so each way between two is its ease alone: from rest to rest, the kit's smooth heave.
  const smooth = { kind: "bezier", x1: 1 / 3, y1: 0, x2: 2 / 3, y2: 1 } as const
  // Smoother yet, every frame's change of speed small and the last ones dying away: his step back, far and quick.
  const smoother = { kind: "points", values: Array.from({ length: 21 }, (_, i) => (i / 20) ** 3 * ((i / 20) * ((i / 20) * 6 - 15) + 10)) } as const
  const heaves = Array.from({ length: count }, (_, i): ReadonlyArray<Seek.Key> => {
    const s = t1 + i * beat
    return [
      { ...pushing(s, i === 0 ? leaning : breath, i === 0 ? strainOf(base) : face.determined), ease: smooth },
      // The heave: it slides a smooth share of the way as he strains in over his leading edge; held as it stops; and a
      // breath back.
      { ...pushing(s + 0.45 * beat, strain, strainOf(base)), ease: smooth },
      { ...pushing(s + 0.6 * beat, strain, strainOf(base)), ease: smooth },
      { ...pushing(s + 0.9 * beat, breath, face.determined), ease: smooth }
    ]
  })
  const glad = { "body.tip": dir * 0.04 }
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: [
      bring(target, box),
      ...spark([
        ...way.sparks.map((each) => ({ ...each, t: mark + ms(each.t), life: (each.life ?? 0) * 1000 })),
        { kind: "shake", t: mark, life: hold, by: 1 },
        { kind: "burst", t: mark, life: 180 + hold, at: near, size: 0.4 * U },
        ...Array.from({ length: count }, (_, i): Spark => ({ kind: "dust", t: mark + ms(t1 + i * beat), life: 450, at: { x: near.x - dir * 1.4 * U + (by * i) / count, y: ground }, size: 0.45 * U, angle: dir > 0 ? Math.PI : 0 })),
        { kind: "emote", t: mark + ms(t1 + 0.3 * beat), life: Math.max(0.6, tr - t1) * 1000, emote: "sweat" }
      ])
    ],
    keys: [
      { at: ms(0), base: "from", spec: { _tag: "Fixed", patch: [] } },
      // The way to the spot, his flaps shut and his eyes on it from the first; and there, as the kit's pin starts to
      // take him in. He breathes from his first step, as the kit's idle has him, never quite still while he holds.
      ...[
        ...way.steps.map((step): Seek.Key => ({
          ...standing(step.t, step.at, step.values, [], step.air === true ? put({ "/floor": null }) : []),
          ease: "linear",
          ...(step.contact === true ? { contact: true } : {})
        })),
        { ...standing(tl, way.end, {}, []), ease: "cubic-out" as const }
      ].map((key, i) => (i === 0 ? { ...key, breathe: BREATH } : key)),
      // Set, determined.
      { at: ms(tl + 0.16), spec: lean(tl + 0.16), ease: "cubic-out" },
      // Coming on faster to the touch; the lean snaps in on the touch's frame.
      { at: -1, spec: lean(tc - 0.001), ease: { kind: "bezier", x1: 1 / 3, y1: (2 * a) / (3 * (1 + a)), x2: 2 / 3, y2: (2 * a) / (3 * (1 + a)) + 1 / 3 }, contact: true },
      { ...pushing(tc, leaning, strainOf(base)), ease: "linear" },
      // The hold, the shake's spark shaking the picture.
      { at: hold, base: "main", spec: { _tag: "Fixed", patch: [] }, ease: "linear" },
      // The touch's press let go, and the heaves.
      { ...pushing(tc + 0.06, leaning, strainOf(base)), ease: smooth },
      ...heaves.flat(),
      // The last heave's beat done: he lets go and steps back to his spot, glad, and rocks to rest. The kit slides him
      // back in a line in 120 ms, at once and stopping dead; here he steps back from rest to rest over a quarter second.
      { ...pushing(tr, breath, face.determined), ease: smooth },
      { ...standing(back, way.end, glad, face.glad), ease: smoother },
      // Eager, 0.3 of his beat is under the quarter second he takes to step back.
      { ...standing(rocks, way.end, glad, face.glad), ease: "linear", settle: { path: "/model/body/tip", by: dir * 0.04, hz: 3.1, decay: 6.9 } },
      { ...standing(rocks + 0.14, way.end, {}, face.glad), ease: "cubic-out" }
    ]
  }
}

// ---------------------------------------------------------------------------------------------- the unpack

/** His eyes on a point of the scene as the kit's look turns them: from where they are in `model`, standing at `at`. */
const lookFrom = (model: Rig.Model, at: Point, scale: number, point: Point): ReadonlyArray<Problem.Edit> => {
  const anchor = P.anchorOf(model)
  const looked = Motion.lookAt(model, { x: anchor.x + (point.x - at.x) / scale, y: anchor.y + (point.y - at.y) / scale })
  return set({ "eyes.gazeX": looked.eyes.gazeX, "eyes.gazeY": looked.eyes.gazeY })
}

/**
 * The kit's way to a spot to act from, Moves.ts's approach, as keys up to `ready`, the ms he is to be up there: where
 * he is there, a key a twentieth of a second before; else its quick hop, a crouch of 120 ms dipping and back up, the
 * hop across at one speed in an arc a little over the higher end, stretched, his flaps lifting and folding, and a
 * squash as he lands, keyed at its bottom and where he is up again. `patch` is what each key holds besides, by where
 * he is, and `up` what the last holds. The ms his way starts, and the ms he lands, where he hops.
 */
const approached = (spec: Readonly<{
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  to: Point
  ready: number
  patch: (at: Point) => ReadonlyArray<Problem.Edit>
  up: ReadonlyArray<Problem.Edit>
}>): Readonly<{ keys: ReadonlyArray<Seek.Key>; start: number; land?: number | undefined }> => {
  const { base, from, patch, ready, to } = spec
  const actor = { model: base, scale: spec.scale, mood: spec.mood }
  const U = P.unitOf(actor)
  const tempo = P.tempoOf(actor)
  const far = Math.hypot(to.x - from.x, to.y - from.y)
  const stood = (ms: number, p: Point, edits: ReadonlyArray<Problem.Edit>, floor: number | null = p.y): Seek.Key => ({
    at: ms,
    base: "from",
    spec: { _tag: "Fixed", patch: [...stand(base), ...patch(p), ...edits, ...put({ "/place/x": p.x, "/place/y": p.y, "/floor": floor })] },
    ease: "linear"
  })
  if (far < 1) return { keys: [stood(ready, from, spec.up)], start: ready - 50 }
  const air = P.clamp(0.24 + far / (12 * U), 0.28, 0.5) * Math.sqrt(tempo.time) * 1000
  const arc = (0.45 * U + Math.max(0, from.y - to.y) * 0.5) * tempo.lift
  const land = ready - 120
  const launch = land - air
  const airAt = (u: number): Point => ({ x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u - arc * 4 * u * (1 - u) })
  return {
    keys: [
      stood(launch - 60, from, squashed(0.82)),
      // Off on the frame he is up again, at the speed the dip comes up at.
      { ...stood(launch, from, squashed(1)), contact: true },
      ...[0.25, 0.5, 0.75].map((u) => stood(launch + air * u, airAt(u), [...stretched(1.1), ...flaps(1.1 * Math.sin(Math.PI * u))], null)),
      { ...stood(land, to, squashed(1)), contact: true },
      stood(land + 60, to, squashed(0.8)),
      stood(ready, to, spec.up)
    ],
    start: launch - 120,
    land
  }
}

/**
 * The unpack as a spec, the kit's put-down by unpacking: he hops back to where his mouth reaches the spot and looks at
 * it, leans back with his flaps opening, and tips forward with them wide until his mouth is on it, their leading tip on
 * it where the engine finds him standing and tipped; the item comes out of him there, turning and growing to its size
 * by the touch, then falls to its spot, fastest as it lands, with a knock in its size; he stands back up in two beats,
 * laughing, and rocks to rest. Its beats are the kit's own, from his `scale` and `mood`, and its sparks the kit's:
 * peanuts as he lands and as the item comes out, "ta-da" and a sparkle. `item` is the id of what he puts down, its `box`
 * at rest where the page has it, brought on hidden in him; `to` is where its middle ends; `floor` is what he stands on,
 * the height he leaves from where it doesn't say. `base` is the model he stands as.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const unpack = (spec: Readonly<{
  id: string
  mark: number
  dir: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  item: string
  box: Box
  to: Point
  floor?: number | undefined
}>): Seek.Act => {
  const { base, box, dir, from, item, mark, scale, to } = spec
  const face = faces(base)
  const laughing = posePatch(base, ["eyes-shut", "laugh"])
  const actor = { model: base, scale, mood: spec.mood }
  const U = P.unitOf(actor)
  const time = P.tempoOf(actor).time
  const ground = spec.floor ?? from.y
  const C = P.middleOf(box)
  // Where his mouth meets the spot, as near as it reaches; where he stands for it; and how far he tips to.
  const M = Moves.mouthFor(actor, to, ground, dir)
  const spot = Moves.mouthSpot(actor, M, ground, dir)
  const mouth = Moves.mouthed(actor, dir, M, ground)
  const tip = mouth.body.tip
  // The kit's pin puts the middle of his flaps' tips on that spot; the line through it they reach to, between the
  // tips' heights, at the leading one, standing there.
  const tips = (["left", "right"] as const).map((side) => {
    const [at, anchor] = [Layout.flapTipAt(mouth, side), P.anchorOf(mouth)]
    return { x: spot.x + (at.x - anchor.x) * scale, y: spot.y + (at.y - anchor.y) * scale }
  })
  const [lead, top, bottom] = [dir > 0 ? Math.max(...tips.map((p) => p.x)) : Math.min(...tips.map((p) => p.x)), Math.min(...tips.map((p) => p.y)), Math.max(...tips.map((p) => p.y))]
  const mouthLine = { x: lead, y: top, width: 0, height: bottom - top }
  const leaned = (by: number) => set({ "body.tip": by, "body.spin": -by * 0.85 })
  const full = set({ "body.bulge": 0.35 })
  const looking = (at: Point) => lookFrom(base, at, scale, to)
  const lean = lookFrom(mouth, spot, scale, to)
  // The item: out of his mouth growing to its size and turning upright by the touch; then falling to its spot, landing
  // at `tp`, and a knock in its size, keyed at his beats.
  const tp = 160
  const itemAt = (d: number, size: number, turn = 0) => pose(item, { dx: M.x + (to.x - M.x) * d - C.x, dy: M.y + (to.y - M.y) * d - C.y, sx: size, sy: size, turn })
  const knocked = (ms: number) => itemAt(1, 1 + 0.1 * P.knock((ms - tp) / 1000))
  // The kit's beats, in ms from the touch: up from the hop, a look at the spot, the lean back with the flaps opening
  // and its end, where he tips in; and after the touch where he starts up, laughs and stands.
  const looks = -640 * time
  const back = [-520 * time, -360 * time, -340 * time] as const
  const [up, laugh, stands] = [120, 400 * time, 650 * time] as const
  const way = approached({ base, scale, mood: spec.mood, from, to: spot, ready: looks - 60, patch: (at) => [...face.glad, ...looking(at)], up: full })
  // A key based on where he starts, standing at the spot, his eyes on where the item goes.
  const at = (ms: number, edits: ReadonlyArray<Problem.Edit>, ease: Seek.Key["ease"] = "linear"): Seek.Key => ({
    at: ms,
    base: "from",
    spec: { _tag: "Fixed", patch: [...stand(base), ...edits, ...looking(spot), ...put({ "/place/x": spot.x, "/place/y": spot.y, "/floor": ground })] },
    ease
  })
  // A key based on the touch's, as he tips in, its stand and tip.
  const tipping = (ms: number, edits: ReadonlyArray<Problem.Edit>, ease: Seek.Key["ease"]): Seek.Key => ({ at: ms, base: "main", spec: { _tag: "Fixed", patch: edits }, ease })
  // A key based on the one before, after the touch.
  const after = (ms: number, edits: ReadonlyArray<Problem.Edit>, ease: Seek.Key["ease"]): Seek.Key => ({ at: ms, base: "before", spec: { _tag: "Fixed", patch: edits }, ease })
  // His first beat up is a smooth way from rest to rest over its 120 ms, split where the item lands, a third of the way
  // through: a quarter of the way up then, and its slopes there, 1.72 and 1.2 times each side's mean, are the eases'
  // ends either side of that key, so he goes on through it at the speed he has.
  const split = (tp - up) / 120
  const share = split * split * (3 - 2 * split)
  const glad = [...face.glad, ...leaned(tip * 0.4), ...flaps(1.3)]
  const peering = [...face.curious, ...full, ...set({ "body.rack": dir * 0.1 })]
  const backed = [...face.curious, ...full, ...set({ "body.tip": dir * 0.06 }), ...flaps(0.9)]
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: [
      bring(item, box),
      ...itemAt(0, 0, dir * 40),
      ...spark([
        ...(way.land === undefined ? [] : [{ kind: "dust" as const, t: mark + way.land, life: 450, at: spot, size: 0.5 * U }]),
        { kind: "dust", t: mark - 50, life: 450, at: to, size: 0.8 * U },
        { kind: "word", t: mark + 50, life: 600, at: { x: to.x + dir * 0.3 * U, y: to.y - 1.2 * U }, size: 0.42 * U, text: "ta-da" },
        { kind: "emote", t: mark + 100, life: 700, emote: "sparkle" }
      ])
    ],
    keys: [
      // He breathes all through, as the kit's figure does, so a hold is never still.
      { at: way.start, base: "from", spec: { _tag: "Fixed", patch: [] }, breathe: BREATH },
      ...way.keys,
      // Up from the hop, and a look at the spot.
      at(looks, [...face.glad, ...full]),
      at(Math.min(looks + 120, back[0]), peering, "cubic-out"),
      ...(looks + 120 < back[0] ? [at(back[0], peering)] : []),
      // Back a little, the flaps opening, held a beat; he goes off it at once, as the kit's snap does.
      at(back[1], backed, { kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 }),
      { ...at(back[2], backed), contact: true },
      // Tipped nine-tenths of the way in, fast out of the lean back, the flaps wide, as the kit's pin has him by now, and
      // the last of it slowly; the item coming out turned, and growing.
      tipping(-200, [...face.determined, ...lean, ...leaned(tip * 0.9), ...set({ "body.spin": -tip * 0.75 * 0.85 }), ...flaps(1.9), ...itemAt(0, 0, dir * 40)], { kind: "bezier", x1: 0.08, y1: 0.5, x2: 0.5, y2: 1 }),
      tipping(-100, itemAt(0, 0.5, dir * 20), "cubic-out"),
      // The touch: his mouth on the spot, his flaps' leading tip on the line through it, read off the drawing, where the
      // engine finds him standing; the item there, its size.
      {
        at: 0,
        base: "from",
        spec: {
          _tag: "During",
          patch: [...stand(base), ...face.yell, ...leaned(tip), ...flaps(1.75), ...lean, ...itemAt(0, 1), ...put({ "/place/y": ground, "/floor": ground })],
          spec: { _tag: "Vary", paths: ["/place/x"], start: [spot.x] }
        },
        goals: [{ _tag: "Touch", part: Scene.PARTS.flaps, on: mouthLine, toward: { x: dir, y: 0 }, within: 1.5 }],
        ease: "cubic-out"
      },
      // Held as the item falls, from rest; it lands at speed as he starts up, and he goes on up at the speed he has.
      after(up, itemAt(P.fall(up / tp), 1), { kind: "bezier", x1: 1 / 3, y1: 0, x2: 2 / 3, y2: 1 / 3 }),
      {
        at: tp,
        base: "before",
        spec: { _tag: "Between", specs: [{ _tag: "Fixed", patch: itemAt(1, 1) }, { _tag: "Fixed", patch: [...glad, ...lean, ...itemAt(1, 1)] }], weights: [1 - share, share] },
        ease: { kind: "bezier", x1: 0.4, y1: 0, x2: 0.75, y2: 0.57 },
        contact: true
      },
      after(up + 120, [...glad, ...knocked(up + 120)], { kind: "bezier", x1: 0.25, y1: 0.3, x2: 0.6, y2: 1 }),
      after(laugh, knocked(laugh), "linear"),
      after(laugh + 120, [...laughing, ...leaned(0), ...flaps(1.7), ...knocked(laugh + 120)], "cubic-out"),
      { ...after(stands, knocked(stands), "linear"), settle: { path: "/model/body/tip", by: dir * 0.05, hz: 3.1, decay: 6.9 } },
      after(stands + 160, [...face.glad, ...flaps(0), ...itemAt(1, 1)], "cubic-out")
    ]
  }
}

// ---------------------------------------------------------------------------------------------- the kit's keys, sampled: the arrive's, the cheer's and the shrug's

/** A kit key's pose as numbers: every number of the model's pose by pointer, with the patches' numbers put on them. */
const poserOf = (model: Rig.Model) => {
  const numbers = Object.fromEntries(Rig.POSE.map((row) => [pointer(row.key), P.numberOf(model, row.key)]))
  return (...patches: ReadonlyArray<ReadonlyArray<Problem.Edit>>): Readonly<Record<string, number>> => {
    const out: Record<string, number> = { ...numbers }
    for (const patch of patches) for (const op of patch) if (op.op === "replace" && typeof op.value === "number" && op.path in out) out[op.path] = op.value
    return out
  }
}

/** A kit key as numbers: it starts at `t` ms and arrives on `to` `dur` ms later by its ease, the kit's three-frame snap where it doesn't say. */
type Beat = Readonly<{ t: number; to: Readonly<Record<string, number>>; dur?: number | undefined; ease?: ((p: number) => number) | undefined }>
type Beats = readonly [Beat, ...ReadonlyArray<Beat>]

/** Each number of the pose by pointer, and its range, which the kit's mix holds it to. */
const RANGES = new Map(Rig.POSE.map((row) => [pointer(row.key), [row.min, row.max] as const]))

/**
 * The pose a kit's keys have at a time, as Engine.keyed has it with the kit's mix: each eases from where the one
 * before had it when it started, every number held to its range, so a snap's overshoot stops at its end.
 */
const keyedAt = (beats: Beats, ms: number): Readonly<Record<string, number>> => {
  const at = (index: number, time: number): Readonly<Record<string, number>> => {
    const beat = beats[index]
    if (beat === undefined || index === 0) return beats[0].to
    const u = (time - beat.t) / Math.max(1e-6, beat.dur ?? 90)
    if (u >= 1) return beat.to
    const from = at(index - 1, beat.t)
    if (u <= 0) return from
    const k = (beat.ease ?? P.snap)(u)
    return Object.fromEntries(
      Object.entries(beat.to).map(([path, value]) => {
        const [low, high] = RANGES.get(path) ?? [-Infinity, Infinity]
        return [path, P.clamp((from[path] ?? value) + (value - (from[path] ?? value)) * k, low, high)]
      })
    )
  }
  return at(beats.reduce((found, beat, index) => (beat.t <= ms ? index : found), 0), ms)
}

/** A spec's key at one of the kit's own times, in ms: a `contact` where something hits, its way in eased by `ease`, a breath from it on. */
type Sample = Readonly<{ own: number; contact?: boolean | undefined; ease?: Seek.Key["ease"]; breathe?: Seek.Key["breathe"] }>

/** Smoothstep's second half, a cubic over even time: the way into a key a smoothstep comes to rest on. */
const SMOOTH_IN: NonNullable<Seek.Key["ease"]> = { kind: "bezier", x1: 1 / 3, y1: 0.5, x2: 2 / 3, y2: 1 }

/** How long the kit's move eases out of the model it starts from, in ms, by smoothstep: Perform's join. */
const JOIN = 100

const TIP = pointer("body.tip")
const SQUASH = pointer("body.squash")
const FLAPS_OPEN = [pointer("flaps.left.open"), pointer("flaps.right.open")] as const

/** The kit's settle after a landing: from `t` ms, the box rocks to rest, `first` radians at most, toward `toward`. */
type Settle = Readonly<{ t: number; first: number; toward: number }>

/**
 * The kit's rock to rest, Perform.rock, as the tip it adds at a time, and the times of its keys: where each half rock
 * starts, a clack, so a contact, and its eighths, to where it is still.
 */
const rockOf = (base: Rig.Model, settle: Settle) => {
  const tipAt = (own: number, squash?: number) => P.rock((own - settle.t) / 1000, squash === undefined ? base : P.put(base, { "body.squash": squash }), settle.first, settle.toward)
  // Each half rock's ends, where the tip comes back upright, to a quarter of a millisecond.
  const ends: Array<number> = [settle.t]
  for (let own = settle.t + 0.25, was = Math.sign(tipAt(own)); own < settle.t + 3000 && was !== 0; own += 0.25) {
    const now = Math.sign(tipAt(own))
    if (now !== was) ends.push(own)
    was = now
  }
  const samples = ends.flatMap((end, i): ReadonlyArray<Sample> => {
    const next = ends[i + 1]
    return next === undefined ? [{ own: end }] : [{ own: end, contact: true }, ...[0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map((k) => ({ own: end + (next - end) * k }))]
  })
  return { tipAt, samples }
}

/**
 * The times a kit's keys are sampled at: where each starts, halfway and where it arrives, at its quarters too where it
 * is long or snaps and a snap at its first eighth, and each again `lag` ms later, where the flaps that trail the body
 * do; and the `join`, out of the model it starts from, at its twelfths. A key that snaps leaves at once where it
 * starts, so its start is a contact, and its flaps'; one that arrives in a frame is a contact at both ends. The verb's
 * `own` samples win where they fall on one of these.
 */
const timesOf = (beats: Beats, lag: number, own: ReadonlyArray<Sample>, join: number): ReadonlyArray<Sample> => {
  const byTime = new Map<number, Sample>()
  const add = (sample: Sample) => byTime.set(Math.round(sample.own * 1000), sample)
  for (let k = 0; k <= 12; k++) add({ own: (join * k) / 12 })
  for (const beat of beats.slice(1)) {
    const dur = beat.dur ?? 90
    // A snap's first eighth, where it leaves fastest, and its overshoot and way back at its quarters.
    const shares = dur < 30 ? [0, 1] : beat.ease === undefined ? [0, 0.125, 0.25, 0.5, 0.75, 1] : dur < 150 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]
    for (const k of shares) for (const t of [beat.t, beat.t + lag]) add({ own: t + dur * k, ...(dur < 30 || (k === 0 && beat.ease === undefined) ? { contact: true } : {}) })
  }
  for (const sample of own) add(sample)
  // Two keys under half a millisecond apart make a way too short to carry a speed through: the contact of them is kept.
  const out: Array<Sample> = []
  for (const sample of [...byTime.values()].sort((a, b) => a.own - b.own)) {
    const last = out.at(-1)
    if (last === undefined || sample.own - last.own >= 0.5 || (last.contact === true && sample.contact === true)) out.push(sample)
    else if (sample.contact === true) out[out.length - 1] = sample
  }
  return out
}

/**
 * A verb the kit keys as poses, as a spec's keys, `base` the model it stands as: at each of its own times sampled, the
 * pose its keys have then, adjusted as the kit adjusts it, its flaps `lag` ms behind them, rocking to rest after each
 * of its `settles` by the kit's own rock, and where he stands and his floor then, each key at `at` of the time, in ms
 * from the mark. Between samples every number's speed carries, so a run of them keeps to the kit's curves. The first
 * is the state the act is planned from, where he stands then, and the kit's pose eases out of it by smoothstep over
 * `join` ms, the kit's join where it doesn't say; he breathes from it on, as the kit's idle has him, and as a sample's
 * `breathe` says from it on. Once the join is over each key says only what has changed since the key before.
 */
const sampled = (spec: Readonly<{
  base: Rig.Model
  beats: Beats
  lag: number
  samples: ReadonlyArray<Sample>
  settles: ReadonlyArray<Settle>
  at: (own: number) => number
  place: (own: number) => Readonly<{ x: number; y: number; floor: number | null }>
  adjust?: ((own: number, numbers: Readonly<Record<string, number>>) => Readonly<Record<string, number>>) | undefined
  join?: number | undefined
}>): ReadonlyArray<Seek.Key> => {
  const join = spec.join ?? JOIN
  const rocks = spec.settles.map((settle) => rockOf(spec.base, settle))
  const tipAt = (own: number, squash?: number) => rocks.reduce((sum, rock) => sum + rock.tipAt(own, squash), 0)
  let before: Readonly<Record<string, number | null>> | undefined
  return timesOf(spec.beats, spec.lag, [...spec.samples, ...rocks.flatMap((rock) => rock.samples)], join).map((sample, i): Seek.Key => {
    const place = spec.place(sample.own)
    const keyed = keyedAt(spec.beats, sample.own)
    const behind = keyedAt(spec.beats, sample.own - spec.lag)
    const adjusted = spec.adjust?.(sample.own, keyed) ?? keyed
    const now: Readonly<Record<string, number | null>> = {
      ...adjusted,
      [TIP]: (adjusted[TIP] ?? 0) + tipAt(sample.own, adjusted[SQUASH]),
      ...Object.fromEntries(FLAPS_OPEN.map((path) => [path, behind[path] ?? 0])),
      "/place/x": place.x,
      "/place/y": place.y,
      "/floor": place.floor
    }
    const joining = i === 0 ? 0 : P.smooth(P.clamp(sample.own / join, 0, 1))
    const first: Seek.Spec = { _tag: "Fixed", patch: put({ "/place/x": place.x, "/place/y": place.y, "/floor": place.floor }) }
    // The main key is solved on the state the act starts from, whatever its base, so it says all.
    const at = spec.at(sample.own)
    const changed = before === undefined || at === 0 ? undefined : Object.fromEntries(Object.entries(now).filter(([path, value]) => value !== before?.[path]))
    before = joining < 1 ? undefined : now
    return {
      at,
      ...(changed === undefined ? { base: "from" } : { base: "before" }),
      spec:
        changed !== undefined
          ? { _tag: "Fixed", patch: put(changed) }
          : joining === 0
            ? first
            : joining < 1
              ? { _tag: "Between", specs: [first, { _tag: "Fixed", patch: [...stand(spec.base), ...put(now)] }], weights: [1 - joining, joining] }
              : { _tag: "Fixed", patch: [...stand(spec.base), ...put(now)] },
      ease: sample.ease ?? "linear",
      ...(sample.contact === true ? { contact: true } : {}),
      ...(i === 0 ? { breathe: BREATH } : sample.breathe === undefined ? {} : { breathe: sample.breathe })
    }
  })
}

/** The faces these verbs make that the others don't, as Moves.ts names them. */
const reacting = (base: Rig.Model) => ({
  laughing: posePatch(base, ["eyes-shut", "laugh"]),
  bored: posePatch(base, ["eyes-sleepy", "hmm"]),
  hmm: posePatch(base, ["eyes-wide", "oh"], { "brows.left.raise": 0.8, "brows.right.raise": -0.2 })
})

/** The flaps open each by its own. */
const flapsBy = (left: number, right: number): ReadonlyArray<Problem.Edit> => set({ "flaps.left.open": left, "flaps.right.open": right })

// ---------------------------------------------------------------------------------------------- the arrive

/**
 * The kit's arrive, Moves.arrive, as a spec: dropped in from `drop` over where he lands, three of his heights where it
 * doesn't say, alarmed and stretched, falling faster, his flaps flung up and the box tipped back; on the touch, on a
 * corner on the floor at `at`, scrunched and squashed, the picture held two frames and shaken; then the box falls flat
 * onto its bottom, faster as it goes, skids on the way he faces, and stands up glad, rocking to rest. `land` is what
 * he lands on, a corner where it doesn't say, and `join` as the read's. The state it starts from must have him at the
 * top of the drop.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const arrive = (spec: Readonly<{ id: string; mark: number; dir?: number | undefined; base: Rig.Model; scale: number; at: Point; land?: "face" | "edge" | "corner" | undefined; drop?: number | undefined; join?: number | undefined }>): Seek.Act => {
  const { at, base, mark } = spec
  const dir = spec.dir ?? 1
  const land = spec.land ?? "corner"
  const actor = { model: base, scale: spec.scale }
  const U = P.unitOf(actor)
  const tall = Moves.heightOf(actor)
  const drop = spec.drop ?? 3 * tall
  // The kit's beats, in its own ms: the fall, the touch on the corner and the box down flat; two frames held on the touch.
  const fall = 420 * Math.sqrt(drop / (3 * tall))
  const tc = 50 + fall
  const lean = land === "corner" ? 0.55 : land === "edge" ? 0.22 : 0
  const td = tc + (land === "face" ? 0 : land === "corner" ? 200 : 130)
  const skid = land === "corner" ? 0.18 * U : 0
  const hold = 67
  const face = faces(base)
  const pose = poserOf(base)
  const tip = (by: number) => set({ "body.tip": by })
  const beats: Beats = [
    { t: 0, to: pose(face.alarmed, flaps(1.2), stretched(1.1), tip(-dir * lean * 0.6)) },
    { t: 50, dur: fall * 0.8, to: pose(face.alarmed, flaps(1.6), stretched(1.12), tip(-dir * lean)) },
    { t: tc - 1, dur: 1, to: pose(face.scrunch, flaps(1.2), squashed(land === "face" ? 0.7 : 0.88), tip(-dir * lean)) },
    ...(land === "face" ? [] : [{ t: td - 1, dur: 1, to: pose(face.scrunch, flaps(0.6), squashed(0.8)) }]),
    { t: td + 120, dur: 100, to: pose(face.glad, stretched(1.06)) },
    { t: td + 300, dur: 140, to: pose(face.glad) }
  ]
  // Off the corner onto its bottom, faster as it goes, as the kit's adjust tips it.
  const adjust = (own: number, numbers: Readonly<Record<string, number>>) => (own > tc && own < td ? { ...numbers, [TIP]: -dir * lean * (1 - P.fall((own - tc) / (td - tc))) } : numbers)
  const top = at.y - drop
  const place = (own: number) =>
    own < tc
      ? { x: at.x, y: top + drop * P.fall(P.clamp((own - 50) / fall, 0, 1)), floor: null }
      : { x: at.x + dir * skid * P.smooth(P.clamp((own - td) / 150, 0, 1)), y: at.y, floor: at.y }
  const contacts = (t: number): ReadonlyArray<Sample> => [{ own: t - 1, contact: true }, { own: t, contact: true, ease: "cubic-out" }]
  const samples = [
    // The fall at its eighths, faster as it goes.
    ...[1, 2, 3, 4, 5, 6, 7].map((k) => ({ own: 50 + (fall * k) / 8 })),
    ...contacts(tc),
    // Over off the corner at its quarters, and the skid's.
    ...(land === "face" ? [] : [[0.25, 0.5, 0.75].map((k) => ({ own: tc + (td - tc) * k })), contacts(td)].flat()),
    ...(skid === 0 ? [] : [0.25, 0.5, 0.75, 1].map((k) => ({ own: td + 150 * k })))
  ]
  const keys = sampled({ base, beats, lag: 67, samples, settles: [{ t: td + 300, first: 0.07, toward: dir }], place, adjust, at: (own) => (own <= tc ? own : own + hold) - tc, join: spec.join })
  const touch = keys.findIndex((key) => key.at === 0)
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    // The kit's sparks; what starts on the touch lives on through its hold, as the kit's freeze holds their age.
    enter: spark([
      { kind: "speed", t: mark - fall, life: fall, at: { x: at.x, y: at.y - tall - 0.4 * U }, size: 1.2 * U, angle: -Math.PI / 2 },
      { kind: "dust", t: mark, life: 450 + hold, at, size: 0.8 * U },
      { kind: "word", t: mark, life: 550 + hold, at: { x: Moves.besideX(actor, base, at.x, dir, 0.45 * U, "plop"), y: at.y - tall - 0.2 * U }, size: 0.45 * U, text: "plop" },
      { kind: "shake", t: mark, life: hold, by: 2 }
    ]),
    // The touch held two frames, as the kit's freeze holds its picture.
    keys: [...keys.slice(0, touch + 1), { at: hold, base: "main", spec: { _tag: "Fixed", patch: [] }, ease: "linear" }, ...keys.slice(touch + 1)]
  }
}

// ---------------------------------------------------------------------------------------------- the cheer

/**
 * The kit's cheer, Moves.cheer, as a spec: a crouch with the flaps folded; a hop straight up, laughing, the flaps flung
 * wide; on the touch, a landing flatter than the crouch; six waves of the flaps, one up as the other comes down; a
 * check mark inked beside him and a sparkle over him; and he stands glad and rocks to rest. In place at `at`, by his
 * mood's tempo, facing `dir`.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const cheer = (spec: Readonly<{ id: string; mark: number; dir?: number | undefined; base: Rig.Model; scale: number; mood?: P.Mood | undefined; at: Point }>): Seek.Act => {
  const { at, base, mark } = spec
  const dir = spec.dir ?? 1
  const tempo = P.TEMPO[spec.mood ?? "calm"]
  const T = tempo.time
  const actor = { model: base, scale: spec.scale }
  const U = P.unitOf(actor)
  // The kit's beats, in its own ms: the crouch, the air, the landing on the touch, and six waves.
  const tu = 240 * T
  const air = 360 * Math.sqrt(T)
  const tl = tu + air
  const wave = 160 * T
  const done = tl + 100 + 6 * wave
  const length = tl + 6 * wave + 400 * T
  const face = faces(base)
  const own = reacting(base)
  const pose = poserOf(base)
  const beats: Beats = [
    { t: 0, to: pose() },
    { t: 40, dur: tu - 40, ease: P.smooth, to: pose(face.determined, flaps(0), squashed(0.84)) },
    { t: tu, dur: 50, to: pose(own.laughing, flaps(2.4), stretched(1.14)) },
    { t: tu + air * 0.5, dur: air * 0.3, to: pose(own.laughing, flaps(2.0), stretched(1.04)) },
    { t: tl - 1, dur: 1, to: pose(face.glad, flaps(1.8), squashed(0.82)) },
    ...Array.from({ length: 6 }, (_, i): Beat => ({ t: tl + 100 + i * wave, dur: wave * 0.6, to: pose(own.laughing, i % 2 === 0 ? flapsBy(2.3, 1.3) : flapsBy(1.3, 2.3)) })),
    { t: done, dur: 160, to: pose(face.glad) }
  ]
  const height = 0.55 * U * tempo.lift
  const place = (t: number) => {
    const u = P.clamp((t - tu) / air, 0, 1)
    return { x: at.x, y: at.y - height * 4 * u * (1 - u), floor: t > tu && t < tl ? null : at.y }
  }
  const samples: ReadonlyArray<Sample> = [
    // The crouch comes to rest as he leaves, and the hop leaves the floor at once.
    { own: tu, contact: true, ease: SMOOTH_IN },
    // The air at its eighths, to the landing on the touch.
    ...[1, 2, 3, 4, 5, 6, 7].map((k) => ({ own: tu + (air * k) / 8 })),
    { own: tl - 1, contact: true },
    { own: tl, contact: true, ease: "cubic-out" }
  ]
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: spark([
      { kind: "ink", t: mark - tl + tu + 80, life: length - tu - 80, at: { x: at.x - dir * 1.7 * U, y: at.y - Moves.heightOf(actor) * 0.7 }, size: 0.7 * U, text: "check" },
      { kind: "dust", t: mark, life: 450, at, size: 0.6 * U },
      { kind: "emote", t: mark + 50, life: 900, emote: "sparkle" }
    ]),
    keys: sampled({ base, beats, lag: 34, samples, settles: [{ t: done, first: 0.04, toward: 1 }], place, at: (t) => t - tl })
  }
}

// ---------------------------------------------------------------------------------------------- the shrug

/**
 * The kit's shrug, Moves.shrug, as a spec: a hmm, the box tipped back a little with his flaps raised unevenly, then
 * over the other way with them higher, a question over him; then the flaps dropped, faster as they go, bored and a
 * little squashed, and he stands and rocks to rest. In place at `at`, by his mood's tempo. It touches nothing: its
 * mark is where he tips over.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const shrug = (spec: Readonly<{ id: string; mark: number; base: Rig.Model; mood?: P.Mood | undefined; at: Point }>): Seek.Act => {
  const { at, base, mark } = spec
  const T = P.TEMPO[spec.mood ?? "calm"].time
  const own = reacting(base)
  const pose = poserOf(base)
  const tip = (by: number) => set({ "body.tip": by })
  const drop = 800 * T
  const beats: Beats = [
    { t: 0, to: pose() },
    { t: 100, dur: 300 * T, ease: P.smooth, to: pose(own.hmm, tip(-0.06), flapsBy(1.1, 0.9)) },
    { t: 450 * T, dur: 200 * T, ease: P.smooth, to: pose(own.hmm, tip(0.06), flapsBy(1.2, 1.3)) },
    { t: drop, dur: 120, ease: P.fall, to: pose(own.bored, flaps(0), squashed(0.95)) },
    { t: 1150 * T, dur: 200, to: pose() }
  ]
  // The drop, faster as it goes and stopped where it lands, the body's and then the flaps' two frames later.
  const dropped = (t: number): ReadonlyArray<Sample> => [{ own: t + 30 }, { own: t + 90 }, { own: t + 119 }, { own: t + 120, contact: true }]
  const samples = [...dropped(drop), ...dropped(drop + 67)]
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: spark([{ kind: "emote", t: mark - 150 * T, life: 900 * T, emote: "question" }]),
    keys: sampled({ base, beats, lag: 67, samples, settles: [{ t: drop + 120, first: 0.04, toward: 1 }], place: () => ({ x: at.x, y: at.y, floor: at.y }), at: (t) => t - 450 * T })
  }
}

// ---------------------------------------------------------------------------------------------- onsite's verbs: the read

/** A pose's numbers by pointer, as the model they put on `base`. */
const KEY_OF: ReadonlyMap<string, string> = new Map(Rig.POSE.map((row) => [pointer(row.key), row.key]))
const modelOf = (base: Rig.Model, numbers: Readonly<Record<string, number>>): Rig.Model =>
  P.put(base, Object.fromEntries(Object.entries(numbers).flatMap(([path, value]) => (KEY_OF.has(path) ? [[KEY_OF.get(path) ?? "", value]] : []))))

const [BEAM_X, BEAM_Y, BEAM_ON, BEAM_SPREAD, GAZE_X, GAZE_Y] = ["beam.x", "beam.y", "beam.on", "beam.spread", "eyes.gazeX", "eyes.gazeY"].map(pointer) as [string, string, string, string, string, string]

/**
 * The kit's read, Moves.scan, as a spec: curious, he racks toward what he reads, then determined, and his scanner beam
 * comes on from his label and sweeps each of its `lines` from its start to its end, eased back to the next one's start
 * between, his eyes on the beam from the first; for a select, the beam spreads over the whole of it on the touch, which
 * is lit with a blink and a "bip!", as he squashes, glad; and he stretches and stands, his beam going off and his eyes
 * back, and rocks to rest. In place at `from`, facing what he reads, its beats the kit's by his `scale` and `mood`.
 * `target` is the id of what he reads, brought on at rest with its `box`; `lines` is how many lines it has, a line a
 * 24 px of its height where it doesn't say. The touch is a key with a goal, the beam's drawn line on its drawn box.
 * `join` is how long he eases out of the model he is planned from, in ms: the kit's 100 where it doesn't say, or the
 * blend of a page that plays the kit's verb live.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const read = (spec: Readonly<{
  id: string
  mark: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  target: string
  box: Box
  lines?: number | undefined
  select?: boolean | undefined
  join?: number | undefined
}>): Seek.Act => {
  const { base, box, from, mark, target } = spec
  const U = P.unitOf({ model: base, scale: spec.scale })
  const T = P.TEMPO[spec.mood ?? "calm"].time
  const n = Math.max(1, spec.lines ?? Math.round(box.height / 24))
  const middle = P.middleOf(box)
  const dir = middle.x >= from.x ? 1 : -1
  const select = spec.select ?? true
  // The kit's beats, in its own ms: the beam on, each line's sweep and the way back to the next, the spread to the touch.
  const lineH = box.height / n
  const narrow = P.clamp((lineH * 0.3) / U, 0.04, 0.4)
  const wide = P.clamp((box.width * 0.5) / U, 0.1, 4)
  const tb = 360 * T
  const sweep = P.clamp(box.width / (5 * U), 0.32, 0.9) * T * 1000
  const back = 100
  const lineAt = (i: number): number => tb + 140 + i * (sweep + back)
  const ts = lineAt(n)
  const tc = ts + 140
  const length = tc + 750 * T
  const pad = Math.min(6, box.width * 0.05)
  const startOf = (i: number): Point => ({ x: dir > 0 ? box.x + pad : box.x + box.width - pad, y: box.y + (i + 0.5) * lineH })
  const endOf = (i: number): Point => ({ x: dir > 0 ? box.x + box.width - pad : box.x + pad, y: box.y + (i + 0.5) * lineH })
  const toward = (a: Point, b: Point, p: number): Point => ({ x: P.lerp(a.x, b.x, p), y: P.lerp(a.y, b.y, p) })
  // Where the beam falls, as the kit's aim has it: each line across at one speed, eased back to the next, the last's end
  // held, and in to its middle by the touch.
  const aim = (t: number): Point => {
    if (t < lineAt(0)) return startOf(0)
    if (t >= ts) return toward(endOf(n - 1), middle, P.smooth(P.span(t, ts, tc)))
    const i = Math.min(n - 1, Math.floor((t - lineAt(0)) / (sweep + back)))
    if (t < lineAt(i) + sweep || i === n - 1) return { x: P.lerp(startOf(i).x, endOf(i).x, P.span(t, lineAt(i), lineAt(i) + sweep)), y: startOf(i).y }
    return toward(endOf(i), startOf(i + 1), P.smooth(P.span(t, lineAt(i) + sweep, lineAt(i + 1))))
  }
  // How much the beam is on, how wide it is, and how much his eyes are on it, as the kit's pin, adjust and look have them;
  // his eyes ease back over 120 ms where the kit's let go at once.
  const on = (t: number): number => (t < tc ? P.span(t, tb, tb + 120) : 1 - P.span(t, tc + 300, tc + 450))
  const spread = (t: number): number => (select ? P.lerp(narrow, wide, P.smooth(P.span(t, ts, tc))) : narrow)
  const watching = (t: number): number => 1 - P.smooth(P.span(t, tc + 300, tc + 420))
  const adjust = (own: number, numbers: Readonly<Record<string, number>>): Readonly<Record<string, number>> => {
    const model = modelOf(base, numbers)
    const anchor = P.anchorOf(model)
    const local = { x: anchor.x + (aim(own).x - from.x) / spec.scale, y: anchor.y + (aim(own).y - from.y) / spec.scale }
    const beam = Layout.tapeFor(model, local)
    const { gazeX, gazeY } = Motion.lookAt(model, local).eyes
    const w = watching(own)
    return {
      ...numbers,
      [BEAM_X]: beam.x,
      [BEAM_Y]: beam.y,
      [BEAM_ON]: on(own),
      [BEAM_SPREAD]: spread(own),
      [GAZE_X]: P.lerp(numbers[GAZE_X] ?? 0, gazeX, w),
      [GAZE_Y]: P.lerp(numbers[GAZE_Y] ?? 0, gazeY, w)
    }
  }
  const face = faces(base)
  const pose = poserOf(base)
  const beats: Beats = [
    { t: 0, to: pose() },
    { t: 100, dur: 140, to: pose(face.curious, set({ "body.rack": dir * 0.08 })) },
    { t: lineAt(0), dur: 120, to: pose(face.determined) },
    { t: tc - 1, dur: 1, to: pose(face.glad, squashed(0.94)) },
    { t: tc + 120, dur: 100, to: pose(face.glad, stretched(1.04)) },
    { t: tc + 300, dur: 120, to: pose(face.glad) }
  ]
  const lines = Array.from({ length: n }, (_, i) => i)
  const samples: ReadonlyArray<Sample> = [
    // The beam coming on; each sweep at its quarters and each way back at its half; the spread to the touch at its
    // quarters; the touch; the beam going off and his eyes coming back.
    ...[0, 60, 120].map((k) => ({ own: tb + k })),
    ...lines.flatMap((i) => [0, 0.25, 0.5, 0.75, 1].map((k) => ({ own: lineAt(i) + sweep * k }))),
    ...lines.slice(1).map((i) => ({ own: lineAt(i) - back / 2 })),
    ...[0, 0.25, 0.5, 0.75].map((k) => ({ own: ts + (tc - ts) * k })),
    { own: tc - 1, contact: true },
    { own: tc, contact: true, ease: "cubic-out" },
    ...[300, 360, 420, 450].map((k) => ({ own: tc + k })),
    { own: length }
  ]
  const keys = sampled({ base, beats, lag: 34, samples, settles: [{ t: tc + 300, first: 0.03, toward: dir }], place: () => ({ x: from.x, y: from.y, floor: from.y }), adjust, at: (own) => own - tc, join: spec.join })
  const touch: Seek.Goal = { _tag: "Touch", part: Scene.PARTS.beam, on: target, within: 1 }
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: [
      bring(target, box),
      ...spark(select ? [{ kind: "select", t: mark, life: length - tc, at: middle, size: box.width, box }, { kind: "word", t: mark, life: 450, at: { x: middle.x, y: box.y - 0.5 * U }, size: 0.36 * U, text: "bip!" }] : [])
    ],
    keys: keys.map((key) => (key.at === 0 ? { ...key, goals: [touch] } : key))
  }
}

// ---------------------------------------------------------------------------------------------- onsite's verbs: the wait

/**
 * The kit's wait, Moves.perch, as a spec: on his spot at `at`, out of the model he is planned from into his stand, he
 * waits through the kit's program from his `seed`, a beat each: a look about, curious, his eyes on a point over him to
 * one side; a flap flicked; a rock on his edges; a teeter, alarmed, where the `edge` he stands on ends near him; a
 * yawn, and bored after it. Past `nap` ms, 4 s where it doesn't say, he falls asleep, squashed a little and his flaps
 * loose, breathing slow and deep, his Zs over him. `length` is how long he waits, in ms, and `join` how long he eases
 * out of the model he is planned from, as the read's. It touches nothing: its mark is where it starts.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const wait = (spec: Readonly<{
  id: string
  mark: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  seed?: number | undefined
  at: Point
  length: number
  edge?: P.Edge | undefined
  nap?: number | undefined
  join?: number | undefined
}>): Seek.Act => {
  const { at, base, length, mark } = spec
  const actor = { model: base, scale: spec.scale }
  const U = P.unitOf(actor)
  const w = base.body.w * U
  const nap = spec.nap ?? 4000
  const beat = 950 * P.TEMPO[spec.mood ?? "calm"].time
  const near = spec.edge === undefined ? 0 : at.x - spec.edge.x0 < 1.6 * w ? -1 : spec.edge.x1 - at.x < 1.6 * w ? 1 : 0
  const program = ["look", "flick", "rock", near === 0 ? "look" : "teeter", "yawn", "rock", "flick", "look"] as const
  const seed = spec.seed ?? 0
  const face = faces(base)
  const own = reacting(base)
  const pose = poserOf(base)
  const beats: Array<Beat> = [{ t: 0, to: pose() }]
  const settles: Array<Settle> = []
  for (let i = 0; i < Math.max(0, Math.floor((Math.min(length, nap) - 400) / beat)); i++) {
    const t = 400 + i * beat
    const side = (i + seed) % 2 === 0 ? 1 : -1
    switch (program[(i + seed) % program.length]) {
      case "look": {
        // His eyes on a point over him to one side and back, as the kit's look has them: a glance, there in a frame, as
        // his face eases into curious and out.
        const point = { x: at.x + side * 3 * U, y: at.y - (1 + (i % 3)) * U }
        const done = t + beat * 0.7
        beats.push(
          { t: t - 1, dur: 1, to: pose(lookFrom(modelOf(base, pose()), at, spec.scale, point)) },
          { t, dur: 120, to: pose(face.curious, lookFrom(modelOf(base, pose(face.curious)), at, spec.scale, point)) },
          { t: done - 1, dur: 1, to: pose(face.curious) },
          { t: done, dur: 150, to: pose() }
        )
        break
      }
      case "flick":
        beats.push({ t, dur: 80, to: pose(set({ [side > 0 ? "flaps.right.open" : "flaps.left.open"]: 0.9 })) }, { t: t + 160, dur: 120, to: pose() })
        break
      case "rock":
        settles.push({ t, first: 0.07, toward: side })
        break
      case "teeter":
        beats.push({ t, dur: 140, to: pose(face.alarmed, set({ "body.tip": -near * 0.18, "body.rack": near * 0.12 })) }, { t: t + 300, dur: 120, to: pose(face.alarmed, set({ "body.tip": near * 0.05 })) }, { t: t + 550, dur: 150, to: pose() })
        break
      case "yawn":
        beats.push({ t, dur: 300, ease: P.smooth, to: pose(posePatch(base, ["eyes-shut"], { "mouth.open": 0.9, "mouth.round": 0.8, "mouth.wide": 0.3 })) }, { t: t + 650, dur: 200, to: pose(own.bored) })
        break
    }
  }
  const sleeping = length > nap
  if (sleeping) beats.push({ t: nap, dur: 600, ease: P.smooth, to: pose(posePatch(base, ["eyes-shut", "oh"], { "mouth.open": 0.15 }), flaps(0.3), squashed(0.97)) })
  const [first, ...rest] = beats.sort((a, b) => a.t - b.t)
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: spark(sleeping ? Array.from({ length: Math.max(0, Math.floor((length - nap - 400) / 1800)) }, (_, i): Spark => ({ kind: "emote", t: mark + nap + 400 + i * 1800, life: 1700, emote: "zzz" })) : []),
    keys: sampled({
      base,
      beats: [first ?? { t: 0, to: pose() }, ...rest],
      lag: 34,
      // Asleep, he breathes slow and deep, as the kit's adjust squashes him; and the wait lasts its length.
      samples: [...(sleeping ? [{ own: nap + 600, breathe: { path: SQUASH, by: 0.03 * 0.97, hz: 1 / 2.2 } }] : []), { own: length }],
      settles,
      place: () => ({ x: at.x, y: at.y, floor: at.y }),
      at: (t) => t,
      join: spec.join
    })
  }
}

// ---------------------------------------------------------------------------------------------- onsite's verbs: the leave

/**
 * The kit's leave, Moves.ship, as a spec: a look up, curious and a little tall; on the touch a postmark thumped onto
 * him, scrunched and squashed, the picture held two frames and shaken; a laugh; then glad, he leans into the way he
 * goes and slides off along his floor to `to`, faster as he goes, leaning back laughing, his top lagging and his flaps
 * fluttering, speed lines and his trail behind him. Its beats are the kit's by his `scale` and `mood`, and `join` is
 * as the read's. It touches nothing: its mark is the thump.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const leave = (spec: Readonly<{ id: string; mark: number; base: Rig.Model; scale: number; mood?: P.Mood | undefined; from: Point; to: Point; join?: number | undefined }>): Seek.Act => {
  const { base, from, mark, to } = spec
  const dir = to.x >= from.x ? 1 : -1
  const actor = { model: base, scale: spec.scale }
  const U = P.unitOf(actor)
  const T = P.TEMPO[spec.mood ?? "calm"].time
  const tall = Moves.heightOf(actor)
  // The kit's beats, in its own ms: the thump on the touch, the slide's start and how long it takes; two frames held.
  const tc = 450 * T
  const ts = tc + 550 * T
  const go = 300 + (Math.abs(to.x - from.x) / (22 * U)) * 1000
  const length = ts + 120 + go
  const hold = 67
  const middle = P.toScene({ x: from.x, y: from.y, scale: spec.scale }, base, Layout.middleAt(base))
  const face = faces(base)
  const own = reacting(base)
  const pose = poserOf(base)
  const rack = (by: number) => set({ "body.rack": by })
  const beats: Beats = [
    { t: 0, to: pose() },
    { t: 80, dur: 120, to: pose(face.curious, stretched(1.03)) },
    { t: tc - 1, dur: 1, to: pose(face.scrunch, squashed(0.84)) },
    { t: tc + 140, dur: 100, to: pose(own.laughing, stretched(1.05)) },
    { t: ts - 140, dur: 120, to: pose(face.glad, squashed(0.94), rack(dir * 0.1)) },
    // His flaps loose as he goes, fluttering as the kit's do from here: a breath on each, the right one a beat ahead.
    { t: ts - 20, dur: 60, to: pose(face.glad, squashed(0.94), rack(dir * 0.1), flaps(0.35)) },
    { t: ts + 100, dur: 140, to: pose(own.laughing, stretched(1.03), rack(-dir * 0.28), flaps(0.35)) }
  ]
  const slideFrom = ts + 120
  const place = (own: number) => ({ x: from.x + (to.x - from.x) * P.fall(P.clamp((own - slideFrom) / go, 0, 1)), y: from.y, floor: from.y })
  const flutter = (path: string): NonNullable<Seek.Key["breathe"]> => ({ path, by: 0.3, hz: 40 / (2 * Math.PI) })
  const samples: ReadonlyArray<Sample> = [
    { own: tc - 1, contact: true },
    { own: tc, contact: true, ease: "cubic-out" },
    { own: ts - 50, breathe: flutter(FLAPS_OPEN[1]) },
    { own: ts, breathe: flutter(FLAPS_OPEN[0]) },
    // The slide at its eighths, faster as it goes, at full speed to its end, where the kit's stops.
    ...[1, 2, 3, 4, 5, 6, 7].map((k) => ({ own: slideFrom + (go * k) / 8 })),
    { own: slideFrom + go, contact: true }
  ]
  const after = (own: number): number => mark + hold + own - tc
  const keys = sampled({ base, beats, lag: 34, samples, settles: [], place, at: (own) => (own <= tc ? own : own + hold) - tc, join: spec.join })
  const touch = keys.findIndex((key) => key.at === 0)
  return {
    id: spec.id,
    mark,
    follow: [...EYES],
    enter: spark([
      { kind: "postmark", t: mark, life: ts - tc + 100 + hold, at: middle, size: 0.9 * U },
      { kind: "burst", t: mark, life: 160 + hold, at: { x: middle.x, y: middle.y - tall * 0.5 }, size: 0.7 * U },
      { kind: "shake", t: mark, life: hold, by: 2 },
      ...[0.25, 0.5, 0.75].map((k): Spark => ({ kind: "speed", t: after(slideFrom + go * k * 0.8), life: 300, at: { x: P.lerp(from.x, to.x, P.fall(k * 0.8)) - dir * U, y: from.y - tall * 0.5 }, size: 1.3 * U, angle: dir > 0 ? Math.PI : 0 })),
      { kind: "trail", t: after(slideFrom), life: length - slideFrom }
    ]),
    // The thump held two frames, as the kit's freeze holds its picture.
    keys: [...keys.slice(0, touch + 1), { at: hold, base: "main", spec: { _tag: "Fixed", patch: [] }, ease: "linear" }, ...keys.slice(touch + 1)]
  }
}

// ---------------------------------------------------------------------------------------------- the grapple

/** Slow out and slow in, as the kit's `smooth` eases its join. */
const SMOOTH: NonNullable<Seek.Key["ease"]> = { kind: "bezier", x1: 0.42, y1: 0, x2: 0.58, y2: 1 }

/** Fast out and slowing all the way in, as `1 - (1 - p)²` eases. */
const QUAD_OUT: NonNullable<Seek.Key["ease"]> = { kind: "bezier", x1: 1 / 3, y1: 2 / 3, x2: 2 / 3, y2: 1 }

/** A key pose arriving out of a hold: gathering speed in a frame or two, as the kit's snap leaves, and slowing long into it. */
const ARRIVE: NonNullable<Seek.Key["ease"]> = { kind: "bezier", x1: 0.3, y1: 0, x2: 0.2, y2: 1 }

/** How fast a held pose creeps, in squash a second, as the kit's breath moves him: about a pixel a second at his top. */
const CREEP = 0.02

/** An act's keys in the order of their times, as they are made out of order. */
const inOrder = (keys: Array<Seek.Key>): ReadonlyArray<Seek.Key> => keys.sort((a, b) => a.at - b.at)

/**
 * A key's patch with some of its numbers varied between `low` and `high`: from the numbers the patch sets them to,
 * and from the key's base's where it doesn't. A during's patch lands on every state the vary tries, so it leaves
 * those numbers out, his model put number by number.
 */
const varying = (patch: ReadonlyArray<Problem.Edit>, paths: ReadonlyArray<string>, low: ReadonlyArray<number>, high: ReadonlyArray<number>): Seek.Spec => {
  const start = new Map<string, number>()
  const rest: Array<Problem.Edit> = []
  const walk = (value: unknown, path: string): void => {
    if (typeof value === "number") {
      if (!paths.includes(path)) rest.push({ op: "replace", path, value })
    } else if (value !== null && typeof value === "object") for (const [key, each] of Object.entries(value)) walk(each, `${path}/${key}`)
  }
  for (const edit of patch) {
    if (edit.op === "replace" && edit.path === "/model") walk(edit.value, edit.path)
    else if (edit.op === "replace" && paths.includes(edit.path) && typeof edit.value === "number") start.set(edit.path, edit.value)
    else rest.push(edit)
  }
  return { _tag: "During", patch: rest, spec: { _tag: "Vary", paths, start: paths.map((path) => start.get(path) ?? null), low, high } }
}

/** A pose of a target about a point of it, as the kit poses one, as the state holds it: about its box's middle. */
const about = (box: Box, origin: Point, pose: Readonly<{ dx: number; dy: number; sx: number; sy: number }>) => {
  const middle = P.middleOf(box)
  return { dx: pose.dx + (1 - pose.sx) * (origin.x - middle.x), dy: pose.dy + (1 - pose.sy) * (origin.y - middle.y), sx: pose.sx, sy: pose.sy }
}

/**
 * The grapple as a spec, the kit's pull by the tape: an aim, a crouch and a stretch up as the tape fires out, his eyes
 * on the point it flies to; on the touch the tape's drawn end on the target's drawing, where the engine finds it, the
 * whole picture held a frame and shaken and the target thwacked small; then heaves, each a lean back over his heel as
 * the target is reeled `by` a share nearer; and the tape let go and zipped back, his flaps a little open as he rocks to
 * rest. Its beats are the kit's own, from how far the point is at his `scale` and `mood`, and its sparks the kit's: a
 * word as it fires, a burst on the touch and peanuts at each heave. `target` is the id of what the tape sticks to,
 * brought on at rest with its `box`; `at` is the point on it, its middle where it doesn't say. `base` is the model he
 * stands as.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const grapple = (spec: Readonly<{
  id: string
  mark: number
  dir: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  target: string
  box: Box
  by: Point
  at?: Point | undefined
}>): Seek.Act => {
  const { base, box, by, dir, from, mark, target } = spec
  const face = faces(base)
  const strain = strainOf(base)
  const actor = { model: base, scale: spec.scale }
  const U = P.unitOf(actor)
  const T = P.TEMPO[spec.mood ?? "calm"].time
  const A = spec.at ?? P.middleOf(box)
  const place = { x: from.x, y: from.y, scale: spec.scale }
  // The kit's beats, in its own seconds from his start: the tape fired, on the point as far after as the point is far,
  // a heave for each 1.2 units of the pull, and the release.
  const far = Math.hypot(A.x - from.x, A.y - (from.y - Moves.heightOf(actor) * 0.5))
  const tf = 0.12 + 0.36 * T
  const tc = tf + 0.1 + far / (16 * U)
  const tugs = P.clamp(Math.round(Math.hypot(by.x, by.y) / (1.2 * U)), 1, 3)
  const beat = 0.44 * T
  const t1 = tc + 0.26 * T
  const tr = t1 + tugs * beat
  const length = tr + 0.7 * T
  // The hold on the touch, and a kit time in ms from the touch, the times after it later by the hold.
  const hold = 67
  const msOf = (t: number): number => (t - tc) * 1000 + (t > tc ? hold : 0)
  // The target at a kit time, as the kit poses it about the point: at rest until the touch, then thwacked small and
  // sprung back, and reeled `by` over the heaves.
  const posedAt = (t: number) => {
    if (t < tc) return { dx: 0, dy: 0, sx: 1, sy: 1 }
    const k = Moves.tugged(t, t1, beat, tugs)
    const thwack = 1 - 0.03 * P.press(t - tc, 0.04)
    return { dx: by.x * k, dy: by.y * k, sx: thwack, sy: thwack }
  }
  // How far the tape is run out to the point, as the kit's pin weighs it: from when it fires until a little after the
  // release, faster at first; none outside that.
  const weightAt = (t: number): number | undefined => (t < tf || t >= tr + 0.15 ? undefined : t < tc ? 1 - (1 - P.span(t, tf, tc)) ** 2 : 1 - P.span(t, tr, tr + 0.15))
  // How slack the tape hangs, as the kit's: a little as it flies, all on the touch, taken up before the first heave and
  // snapped taut at each, and loose as it lets go, after it.
  const slackAt = (t: number): number => (t < tc ? 0.25 : t < t1 ? 1 - P.span(t, tc + 0.05, t1) : t <= tr ? 0.15 * (1 - Math.sin(Math.PI * Math.min(1, ((t - t1) % beat) / (beat * 0.4)))) : 0.6)
  // The flaps a little open as he lets go and shut as he settles, two frames behind the body, as the kit's lag has them.
  const flapsOf = lagging([[msOf(tr), 0], [msOf(tr + 0.12), 0.6], [msOf(tr + 0.3 * T), 0.6], [msOf(tr + 0.3 * T + 0.14), 0]])
  // A point of the scene in his own picture, where he stands.
  const ownOf = (model: Rig.Model, point: Point): Point => {
    const anchor = P.anchorOf(model)
    return { x: anchor.x + (point.x - place.x) / place.scale, y: anchor.y + (point.y - place.y) / place.scale }
  }
  // All a key holds at a kit time, from a face and the body's numbers: the tape aimed at the point on the target as the
  // kit's pin aims it, run out as far as it weighs, and his eyes on the point until he lets go, from the body as it is
  // posed; the flaps as they trail; and the target posed.
  const at = (t: number, looks: ReadonlyArray<Problem.Edit>, values: Readonly<Record<string, number>> = {}): ReadonlyArray<Problem.Edit> => {
    const model = P.put(base, values)
    const posed = posedAt(t)
    const point = ownOf(model, { x: A.x + posed.dx, y: A.y + posed.dy })
    const w = weightAt(t)
    const aim = Layout.tapeFor(model, point)
    const tape = w === undefined ? {} : { "tape.x": aim.x, "tape.y": aim.y, "tape.reach": P.lerp(base.tape.reach, 1, w) }
    const eyes = Motion.lookAt(model, point).eyes
    return [
      ...stand(base),
      ...looks,
      ...set({ ...values, ...tape, "tape.slack": slackAt(t), ...(t <= tr ? { "eyes.gazeX": eyes.gazeX, "eyes.gazeY": eyes.gazeY } : {}) }),
      ...flaps(flapsOf(msOf(t))),
      ...pose(target, about(box, A, posed))
    ]
  }
  const key = (t: number, looks: ReadonlyArray<Problem.Edit>, values: Readonly<Record<string, number>> = {}, rest: Partial<Seek.Key> = {}): Seek.Key => ({
    at: msOf(t),
    base: "from",
    spec: { _tag: "Fixed", patch: at(t, looks, values) },
    ease: ARRIVE,
    ...rest
  })
  // A pose held since a ms, creeping as the kit's breath moves him, so he is never dead still: a key at a kit time.
  const held = (t: number, since: number, looks: ReadonlyArray<Problem.Edit>, values: Readonly<Record<string, number>> = {}, rest: Partial<Seek.Key> = {}): Seek.Key =>
    key(t, looks, { ...values, "body.squash": (values["body.squash"] ?? base.body.squash) + (CREEP * (msOf(t) - since)) / 1000 }, { ease: "linear", ...rest })
  const aim = { "body.rack": -dir * 0.1 }
  const fire = { "body.rack": dir * 0.16, ...stretchOf(1.06) }
  const touched = { "body.rack": dir * 0.04 }
  const heave = { "body.tip": dir * 0.22, "body.rack": -dir * 0.2 }
  const tugging = Array.from({ length: tugs }, (_, i): ReadonlyArray<Seek.Key> => {
    const t = t1 + i * beat
    return [
      // Held until he gathers for the heave: on the touch's pose for the first, on the last heave's for the rest.
      i === 0 ? held(t - 0.1 * T, hold, face.determined, touched) : held(t - 0.1 * T, msOf(t - beat * 0.68), strain, heave),
      // Gathered, tipped forward a little; then heaved back over his heel at once, as the kit's snap leaves, the target
      // reeled in as he goes, and held.
      key(t, face.determined, { "body.tip": -dir * 0.05 }, { contact: true }),
      key(t + beat * 0.32, strain, heave, { ease: "cubic-out" }),
      held(t + beat * 0.45, msOf(t + beat * 0.32), strain, heave)
    ]
  }).flat()
  return {
    id: spec.id,
    mark,
    enter: [
      bring(target, box),
      ...spark([
        { kind: "word", t: mark + msOf(tf), life: 400, at: { x: from.x - dir * 0.6 * U, y: from.y - Moves.heightOf(actor) - 0.3 * U }, size: 0.38 * U, text: "thwip" },
        { kind: "burst", t: mark, life: 200 + hold, at: A, size: 0.45 * U },
        ...Array.from({ length: tugs }, (_, i): Spark => ({ kind: "dust", t: mark + msOf(t1 + i * beat), life: 450, at: from, size: 0.45 * U, angle: dir > 0 ? 0 : Math.PI })),
        { kind: "shake", t: mark, life: hold, by: 1 }
      ])
    ],
    keys: inOrder([
      { at: msOf(0), base: "from", spec: { _tag: "Fixed", patch: [] } },
      // Out of the model he starts from onto his stand over a tenth of a second, his eyes on the point, and held.
      key(0.1, [], {}, { ease: SMOOTH }),
      held(0.12, msOf(0.1), []),
      // The aim, racked back a little, and held until the crouch.
      key(0.26, face.curious, aim),
      held(tf - 0.14 * T, msOf(0.26), face.curious, aim),
      // The crouch, and the fire: up tall at once, yelling, as the tape flies out, as a leap leaves its crouch.
      key(tf, face.determined, { "body.rack": -dir * 0.14, ...squashOf(0.9) }, { contact: true }),
      key(tf + 0.05, face.yell, fire, { ease: "cubic-out" }),
      // Held while the tape flies, run out faster at first, until a frame before the touch.
      held(tc - 0.001, msOf(tf + 0.05), face.yell, fire, { ease: QUAD_OUT, contact: true }),
      // The touch: the tape's end on the target, read off the drawing, the aim the kit's pin gives for a start.
      {
        at: 0,
        base: "from",
        spec: varying(at(tc, face.determined, touched), ["/model/tape/x", "/model/tape/y"], [-24, -24], [24, 24]),
        goals: [{ _tag: "Touch", part: Scene.PARTS.tape, on: target, within: 1 }],
        ease: "cubic-out"
      },
      // The hold, his shake's spark shaking him.
      { at: hold, base: "main", spec: { _tag: "Fixed", patch: [] }, ease: "linear" },
      ...tugging,
      // Held on the last heave until he lets go, the tape taut.
      held(tr, msOf(tr - beat * 0.68), strain, heave, { contact: true }),
      // The release, the kit's last touch: upright and glad at once, his eyes off the point, the tape zipping back; held.
      key(tr + 0.12, face.glad, {}, { ease: "cubic-out" }),
      held(tr + 0.15, msOf(tr + 0.12), face.glad),
      held(tr + 0.12 + 0.067, msOf(tr + 0.12), face.glad),
      // Rocking to rest, as the kit's settle starts, and the flaps shut after him.
      held(tr + 0.3 * T, msOf(tr + 0.12), face.glad, {}, { settle: { path: "/model/body/tip", by: -dir * 0.05, hz: 3.1, decay: 6.9 } }),
      key(tr + 0.3 * T + 0.14, face.glad),
      key(tr + 0.3 * T + 0.14 + 0.067, face.glad, {}, { ease: "linear", breathe: BREATH }),
      key(length, face.glad, {}, { ease: "linear" })
    ])
  }
}

// ---------------------------------------------------------------------------------------------- the bite

/** Slow off the mark and fastest as it arrives, as the kit's `fall` eases. */
const FALL: NonNullable<Seek.Key["ease"]> = { kind: "bezier", x1: 1 / 3, y1: 0, x2: 2 / 3, y2: 1 / 3 }

/**
 * The bite as a spec, the kit's grab and pull by the flaps as a jaw: he gets close as the kit does, by a scoot when it
 * is near and a hop when it is far, his eyes on the point; a look, a wind-up back on his heels with the flaps creeping
 * open, a lunge with the jaw wide, and on the touch the flaps shut, a flap's drawn edge on the target's drawing, at the
 * stand and the lean over his leading edge the engine finds, the whole picture held a frame and shaken and the target
 * pinched; then two heaves back, racked against the pull, the target dragged `by` and the jaw kept on it, found again
 * at each beat; and a release that springs the flaps open, and he stands back on his spot and rocks to rest. His
 * bottom stays on `from`'s floor throughout. Its beats are the kit's own, at his `scale`
 * and `mood`, and its sparks the kit's: a burst and a word on the touch and peanuts at the first heave. `target` is the
 * id of what he bites, brought on at rest with its `box`; `at` is the point the jaw shuts on, the target's near edge as
 * high as the jaw reaches where it doesn't say. `base` is the model he stands as.
 *
 * @stability unstable
 * @category specs
 * @since 0.1.0
 */
export const bite = (spec: Readonly<{
  id: string
  mark: number
  dir: number
  base: Rig.Model
  scale: number
  mood?: P.Mood | undefined
  from: Point
  target: string
  box: Box
  by: Point
  at?: Point | undefined
}>): Seek.Act => {
  const { base, box, by, dir, from, mark, target } = spec
  const face = faces(base)
  const strain = strainOf(base)
  const actor = { model: base, scale: spec.scale, ...(spec.mood === undefined ? {} : { mood: spec.mood }) }
  const U = P.unitOf(actor)
  const tempo = P.TEMPO[spec.mood ?? "calm"]
  const T = tempo.time
  const ground = from.y
  const toward = { x: dir, y: 0 }
  // Where the jaw shuts, as the kit finds it: the target's near edge, as high as the jaw reaches where its middle is
  // out of reach; the jaw leaned over its leading edge as far as it takes to get there, and where he stands for it.
  const G = spec.at ?? Moves.inReach(base, "flaps", toward, { x: dir > 0 ? box.x : box.x + box.width, y: P.middleOf(box).y }, ground, spec.scale, 1.65, box)
  const lean = P.tipTo(base, "flaps", toward, ground - G.y, spec.scale, 1.65)
  const leaned = (k: number) => ({ "body.tip": lean * k, "body.spin": -lean * k * 0.85 })
  const spot = Moves.spotFor(actor, P.put(base, leaned(1)), "flaps", toward, G, ground)
  // Getting close along his floor, as the kit's approach does: nothing when he is there, a scoot when it is near, else
  // a quick hop with a short crouch, a low arc and a squash as he lands.
  const far = Math.abs(spot.x - from.x)
  const w = base.body.w * U
  const scooting = far >= 1 && far < 1.4 * w ? Moves.scoot(actor, { from, to: spot }) : undefined
  const air = P.clamp(0.24 + far / (12 * U), 0.28, 0.5) * Math.sqrt(T)
  const ready = far < 1 ? 0.05 : scooting !== undefined ? scooting.contact : 0.12 + air + 0.12
  // The kit's beats, in its own seconds from his start: a look, a wind-up, the lunge and the touch; two heaves, each
  // longer as the pull is far; the release.
  const tl = ready + 0.06
  const tw = tl + 0.34 * T
  const tc = tw + 0.2 * T
  const t1 = tc + 0.14
  const beat = (0.4 + Math.hypot(by.x, by.y) / (10 * U)) * T
  const tr = t1 + 2 * beat
  const length = tr + 0.8 * T
  // The hold on the touch, and a kit time in ms from the touch, the times after it later by the hold.
  const hold = 67
  const msOf = (t: number): number => (t - tc) * 1000 + (t > tc ? hold : 0)
  // The target at a kit time, as the kit poses it about the point the jaw shuts on: at rest until the touch, then
  // pinched and sprung back, dragged `by` over the heaves, stretched along the way as each pulls and knocked as he lets go.
  const movedAt = (t: number) => {
    if (t < tc) return { dx: 0, dy: 0, sx: 1, sy: 1 }
    const pinch = P.press(t - tc, 0.05)
    const heave = t > t1 && t < tr ? Math.abs(Math.sin(((Math.PI * (t - t1)) / beat) % Math.PI)) : 0
    const k = Moves.tugged(t, t1, beat, 2) + 0.05 * P.knock(t - tr)
    const long = Math.max(1, Math.hypot(by.x, by.y))
    return { dx: by.x * k, dy: by.y * k, sx: 1 + (0.05 * heave * Math.abs(by.x)) / long - 0.05 * pinch, sy: 1 + (0.05 * heave * Math.abs(by.y)) / long - 0.03 * pinch }
  }
  // All a key holds at a kit time, standing at `x`, his spot where it doesn't say: a face and the body's numbers, the
  // flaps open by as much, his eyes on the point until he lets go, and the target posed.
  const at = (t: number, looks: ReadonlyArray<Problem.Edit>, values: Readonly<Record<string, number>> = {}, open = 0, x = spot.x): ReadonlyArray<Problem.Edit> => {
    const model = P.put(base, values)
    const moved = movedAt(t)
    const anchor = P.anchorOf(model)
    const point = { x: anchor.x + (G.x + moved.dx - x) / spec.scale, y: anchor.y + (G.y + moved.dy - ground) / spec.scale }
    const eyes = Motion.lookAt(model, point).eyes
    return [
      ...stand(base),
      ...looks,
      ...set({ ...values, ...(t <= tr ? { "eyes.gazeX": eyes.gazeX, "eyes.gazeY": eyes.gazeY } : {}) }),
      ...flaps(open),
      ...pose(target, about(box, G, moved)),
      ...put({ "/place/x": x })
    ]
  }
  const key = (t: number, looks: ReadonlyArray<Problem.Edit>, values: Readonly<Record<string, number>> = {}, open = 0, rest: Partial<Seek.Key> = {}, x = spot.x): Seek.Key => ({
    at: msOf(t),
    base: "from",
    spec: { _tag: "Fixed", patch: at(t, looks, values, open, x) },
    ease: ARRIVE,
    ...rest
  })
  // A pose held since a ms, creeping as the kit's breath moves him.
  const creep = (values: Readonly<Record<string, number>>, t: number, since: number) => ({ ...values, "body.squash": (values["body.squash"] ?? base.body.squash) + (CREEP * (msOf(t) - since)) / 1000 })
  // The jaw on the target, the way the point it shuts on is from it: on its near side where the point is on it, up to
  // its bottom where it is under it, as here, where the target is out of reach, and down on its top where over it; and
  // held there between the touch and the release, where he stands and how far he leans found again at each beat, from
  // the key before, so a flap's drawn edge stays on the target's drawing as it is dragged.
  const way = G.y > box.y + box.height ? { x: 0, y: -1 } : G.y < box.y ? { x: 0, y: 1 } : toward
  const touch: Seek.Goal = { _tag: "Touch", part: Scene.PARTS.flaps, on: target, toward: way, bite: 6, within: 1.5 }
  // Where he stands and how far he leans: as far over his leading edge as the kit's pin tips him, and back on his heels
  // as far as the wind-up, as a heave racks him.
  const STAND = ["/place/x", "/model/body/tip"]
  const [most, back] = dir > 0 ? [-1.65, 0.3] : [-0.3, 1.65]
  const [low, high] = [[-1e5, most], [1e5, back]]
  const bitten = (t: number, looks: ReadonlyArray<Problem.Edit>, values: Readonly<Record<string, number>>, rest: Partial<Seek.Key> = {}): Seek.Key => ({
    at: msOf(t),
    base: "before",
    spec: varying(at(t, looks, { "body.spin": leaned(1)["body.spin"], ...values }, 0, spot.x + movedAt(t).dx), ["/model/body/tip", "/model/body/squash"], [most, 0.8], [back, 1.05]),
    goals: [touch],
    ease: SMOOTH,
    ...rest
  })
  const approach: ReadonlyArray<Seek.Key> =
    scooting !== undefined
      ? // The scoot, as Moves.scoot goes: the base slides on under a top that stays put, so he racks back, then the top
        // comes over to catch up; keyed at each step's quarters.
        Array.from({ length: Math.max(1, Math.ceil(far / (w * 0.42))) }, (_, k) =>
          [0.25, 0.5, 0.7, 1].map((f) => {
            const t = 0.1 + (k + f) * 0.36 * T
            const frame = scooting.at(t)
            return key(t, [], { "body.rack": frame.model.body.rack }, 0, { ease: "linear" }, frame.place.x)
          })
        ).flat()
      : far < 1
        ? []
        : [
            // The quick hop: a short crouch, off at once, an arc onto the spot and a squash as he lands.
            key(0.06, [], squashOf(0.82), 0, {}, from.x),
            key(0.12, [], stretchOf(1.1), 1.1, {}, from.x),
            key(0.12 + air, [], squashOf(1), 0, { ease: "linear", arc: { path: "/place/y", by: -0.45 * U * tempo.lift } }),
            key(0.12 + air + 0.06, [], squashOf(0.8)),
            key(ready, [], squashOf(1))
          ]
  const wound = { "body.tip": dir * 0.1, "body.rack": -dir * 0.12 }
  // Where he stands after he lets go: where the pull left him, back on his spot by the time he is up.
  const backAt = (t: number): number => spot.x + movedAt(tr).dx * (1 - P.smooth(P.clamp((t - tr) / (0.2 * T + 0.14), 0, 1)))
  return {
    id: spec.id,
    mark,
    enter: [
      bring(target, box),
      ...spark([
        ...(scooting === undefined && far >= 1 ? [{ kind: "dust" as const, t: mark + msOf(0.12 + air), life: 450, at: spot, size: 0.5 * U }] : []),
        { kind: "burst", t: mark, life: 200 + hold, at: G, size: 0.5 * U },
        { kind: "word", t: mark, life: 500 + hold, at: { x: G.x + dir * 0.4 * U, y: G.y - 1.1 * U }, size: 0.42 * U, text: "chomp" },
        { kind: "dust", t: mark + msOf(t1), life: 450, at: { x: from.x, y: ground }, size: 0.5 * U },
        { kind: "shake", t: mark, life: hold, by: 1.5 }
      ])
    ],
    keys: inOrder([
      { at: msOf(0), base: "from", spec: { _tag: "Fixed", patch: [] } },
      // Out of the model he starts from onto his stand, his eyes on the point: over a tenth of a second where he is
      // there, or into the approach's first step.
      ...(far < 1 ? [key(0.1, [], {}, 0, { ease: SMOOTH }, from.x)] : []),
      ...approach,
      // Held on his spot; the look, racked forward a little; the wind-up, back on his heels, the jaw creeping open; the
      // lunge's start, leaned in with the jaw wide, yelling.
      key(tl, [], creep({}, tl, msOf(ready)), 0, { ease: "linear" }),
      key(Math.min(tl + 0.12, tw - 0.22 * T), face.curious, { "body.rack": dir * 0.12 }),
      key(tw - 0.02 * T, face.determined, wound, 0.7, { ease: SMOOTH }),
      key(tw, face.determined, creep(wound, tw, msOf(tw - 0.02 * T)), 0.7, { ease: "linear", contact: true }),
      key(tw + 0.1, face.yell, leaned(0.7), 1.8, { ease: "cubic-out" }),
      // On into the touch's stand and lean, the jaw still wide a frame before it, arriving at speed.
      { at: -1, base: "main", spec: { _tag: "Fixed", patch: [...face.yell, ...flaps(1.8)] }, ease: "linear", contact: true },
      // The touch: the flaps shut, a flap's drawn edge on the target's drawing, read off the drawing.
      {
        at: 0,
        base: "from",
        spec: varying(at(tc, face.scrunch, leaned(1), 0, spot.x), STAND, low, high),
        goals: [touch],
        ease: "cubic-out"
      },
      // The hold, his shake's spark shaking him.
      { at: hold, base: "main", spec: { _tag: "Fixed", patch: [] }, ease: "linear" },
      // Two heaves: racked back against the pull and straining, the target dragged; a breath between, and again harder.
      bitten(t1, face.scrunch, creep({}, t1, hold)),
      bitten(t1 + 0.12, strain, { "body.rack": -dir * 0.22, "body.bulge": 0.4 }),
      bitten(t1 + beat * 0.45, strain, creep({ "body.rack": -dir * 0.22, "body.bulge": 0.4 }, t1 + beat * 0.45, msOf(t1 + 0.12))),
      bitten(t1 + beat * 0.6, strain, creep({ "body.rack": -dir * 0.22, "body.bulge": 0.4 }, t1 + beat * 0.6, msOf(t1 + 0.12))),
      bitten(t1 + beat * 0.6 + 0.1, face.determined, { "body.rack": -dir * 0.08 }),
      bitten(t1 + beat, face.determined, creep({ "body.rack": -dir * 0.08 }, t1 + beat, msOf(t1 + beat * 0.6 + 0.1))),
      bitten(t1 + beat + 0.12, strain, { "body.rack": -dir * 0.25, "body.bulge": 0.5 }),
      bitten(t1 + beat * 1.45, strain, creep({ "body.rack": -dir * 0.25, "body.bulge": 0.5 }, t1 + beat * 1.45, msOf(t1 + beat + 0.12))),
      bitten(tr - 0.001, strain, creep({ "body.rack": -dir * 0.25, "body.bulge": 0.5 }, tr - 0.001, msOf(t1 + beat + 0.12))),
      // The release, the jaw's last touch: sprung open at once, alarmed, unracked, still where the pull left him and as
      // he leaned; then upright as the kit's pin lets go, not back into the touch's lean, which the pull has taken him
      // past, and sliding back onto his spot as he gets up.
      { at: msOf(tr), base: "before", spec: { _tag: "Fixed", patch: at(tr, face.alarmed, { "body.rack": 0, "body.bulge": 0 }, 1.4, backAt(tr)).filter((edit) => edit.path !== "/model") }, ease: "linear", contact: true },
      key(tr + 0.12, face.alarmed, {}, 1.4, { ease: "linear" }, backAt(tr + 0.12)),
      key(tr + 0.2 * T, face.alarmed, creep({}, tr + 0.2 * T, msOf(tr + 0.12)), 1.4, { ease: "linear" }, backAt(tr + 0.2 * T)),
      // Up, glad, the flaps falling to a little open; held, and shut as he rocks to rest.
      key(tr + 0.2 * T + 0.14, face.glad, {}, 0.5, { ease: FALL }),
      key(tr + 0.45 * T, face.glad, creep({}, tr + 0.45 * T, msOf(tr + 0.2 * T + 0.14)), 0.5, { ease: "linear", settle: { path: "/model/body/tip", by: dir * 0.05, hz: 3.1, decay: 6.9 } }),
      key(tr + 0.45 * T + 0.12, face.glad, {}, 0, { breathe: BREATH }),
      key(length, face.glad, {}, 0, { ease: "linear" })
    ])
  }
}
