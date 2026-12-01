/**
 * The verbs a figure acts on a page, as a contract any body keeps, and three any body acts through its rig alone. Each
 * verb takes its targets as plain data in the scene's space, a point, a box or an edge, and gives a move: how long it
 * is, when and where it touches what, how what it touches moves, and where it ends. A body keeps only how it looks
 * doing it, so a page answering the touches with real input can't tell two bodies apart.
 *
 * @since 0.1.0
 */
import type { Box, Point } from "../../model/Mark.ts"
import type * as Act from "./Act.ts"
import * as Engine from "./Engine.ts"
import * as Time from "./Time.ts"

/**
 * Something a move touches: the id the caller knows it by and its box at rest, in the scene.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Target = Readonly<{ id: string; box: Box }>

/**
 * A level edge of the scene a body may stand on, from `x0` to `x1` at `y`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Edge = Readonly<{ x0: number; x1: number; y: number }>

/**
 * What each verb takes, plain data in the scene's space. `from` is where the body stands when it starts; `floor`, where
 * given, is the height it stands on near the target when that is not `from`'s.
 *
 * - `travel`: go from a point of a floor to a point of the same or another floor.
 * - `press`: press a target down from above, at a point of its top or its top's middle.
 * - `poke`: touch a small target at a point of it or its near side's middle.
 * - `grab`: take hold of a target near the body and drag it `by`.
 * - `pull`: take hold of a target from afar and draw it `by`; with `by` up, a scroll.
 * - `push`: shove a target standing on the body's floor `by` across.
 * - `carry`: pick up an item, take it, and put it down with its middle at `to`: a drag and drop.
 * - `read`: read a target's lines, and select it.
 * - `type`: type words into a field.
 * - `reach`: get up onto an edge above.
 * - `wait`: wait at a point for a time, on an edge if given.
 * - `react`: answer what a page said, `ok` or not, at a point, toward what refused it if anything did.
 * - `leave`: go, to a point off the page.
 * - `arrive`: come onto the page at a point.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Specs = {
  readonly travel: Readonly<{ from: Point; to: Point }>
  readonly press: Readonly<{ from: Point; target: Target; at?: Point | undefined }>
  readonly poke: Readonly<{ from: Point; target: Target; at?: Point | undefined; floor?: number | undefined }>
  readonly grab: Readonly<{ from: Point; target: Target; by: Point; at?: Point | undefined; floor?: number | undefined }>
  readonly pull: Readonly<{ from: Point; target: Target; by: Point; at?: Point | undefined }>
  readonly push: Readonly<{ from: Point; target: Target; by: number; floor?: number | undefined }>
  readonly carry: Readonly<{ from: Point; item: Target; to: Point; floor?: number | undefined; toFloor?: number | undefined }>
  readonly read: Readonly<{ from: Point; target: Target; lines?: number | undefined; select?: boolean | undefined }>
  readonly type: Readonly<{ from: Point; field: Target; text: string }>
  readonly reach: Readonly<{ from: Point; edge: Edge }>
  readonly wait: Readonly<{ at: Point; length: number; edge?: Edge | undefined }>
  readonly react: Readonly<{ at: Point; ok: boolean; target?: Target | undefined }>
  readonly leave: Readonly<{ from: Point; to: Point }>
  readonly arrive: Readonly<{ at: Point }>
}

/**
 * A verb's name.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Verb = keyof Specs

/**
 * Every verb, in the order a page meets them.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const VERBS: ReadonlyArray<Verb> = ["arrive", "travel", "wait", "read", "poke", "press", "type", "grab", "pull", "push", "carry", "reach", "react", "leave"]

/**
 * A body: how it acts each verb `V` it has, for an actor of its own kind `A`, as moves over its model `M`, its frames
 * `F` and its touches `C`. A body with every verb is a `Body<A, M, F, C>`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Body<A, M, F extends Act.Frame<M> = Act.Frame<M>, C extends Act.Touched = Act.Touched, V extends Verb = Verb> = {
  readonly [K in V]: (actor: A, spec: Specs[K]) => Act.Move<M, F, C>
}

/**
 * One step of a script: a verb, and its spec from where the last step ended, acted by any body that has the verb.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Step<V extends Verb> = <A, M, F extends Act.Frame<M>, C extends Act.Touched>(body: Body<A, M, F, C, V>, actor: A, from: Point) => Act.Move<M, F, C>

/**
 * A step of a script: the verb, and its spec made from the point the last step ended on.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const step =
  <V extends Verb>(verb: V, spec: (from: Point) => Specs[V]): Step<V> =>
  (body, actor, from) =>
    body[verb](actor, spec(from))

/**
 * Steps one after another, each starting where the last ended: any body with their verbs acts the same script.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const script = <A, M, F extends Act.Frame<M>, C extends Act.Touched, V extends Verb>(body: Body<A, M, F, C, V>, actor: A, start: Point, steps: ReadonlyArray<Step<V>>): ReadonlyArray<Act.Move<M, F, C>> =>
  steps.reduce<ReadonlyArray<Act.Move<M, F, C>>>((acts, each) => {
    const last = acts[acts.length - 1]
    return [...acts, each(body, actor, last === undefined ? start : { x: last.end.x, y: last.end.y })]
  }, [])

// ---------------------------------------------------------------------------------------------- any body's

/**
 * Who acts a verb any body has: the body at rest, its size in the scene, its breath's seed, and the key of the number
 * that squashes it on a landing, 1 at rest, where it has one.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Actor<M> = Readonly<{ model: M; scale: number; seed?: number | undefined; squash?: string | undefined }>

/**
 * The parts a body names for the verbs any body has: the `bottom` it lands on and the `corner` it pokes with, the one
 * that leads the way it leans.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Parts = "bottom" | "corner"

/** A share eased out, quick then slow. */
const out = (p: number): number => 1 - (1 - p) * (1 - p)

/** The keys of a landing at `t`: squashed as it lands, then back, where the body squashes. */
const landing = <M, T extends string>(rig: Engine.Rig<M, T>, actor: Actor<M>, t: number): ReadonlyArray<Engine.Key<M>> =>
  actor.squash === undefined ? [] : [{ ...Time.arriving(t, 0.05), model: rig.set(actor.model, { [actor.squash]: 0.85 }) }, { t: t + 0.04, dur: 0.16, model: actor.model, ease: out }]

/**
 * Go from a point of a floor to a point of the same or another floor by hops, each about 120 pixels at the body's own
 * size: its bottom lands on `from`'s floor at the end of each but the last, and on `to`'s at the end of that.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const travel = <M, T extends string>(rig: Engine.Rig<M, T | Parts>, actor: Actor<M>, spec: Specs["travel"]): Act.Move<M> => {
  const count = Math.max(1, Math.ceil(Math.abs(spec.to.x - spec.from.x) / (120 * actor.scale)))
  const hop = 0.36
  const lands = Array.from({ length: count }, (_, i) => ({ t: 0.1 + (i + 1) * hop, at: { x: spec.from.x + ((spec.to.x - spec.from.x) * (i + 1)) / count, y: i === count - 1 ? spec.to.y : spec.from.y } }))
  const last = lands[lands.length - 1]?.t ?? 0
  const landed = (t: number) => lands.find((land) => t >= land.t && t < land.t + 0.06)
  return Engine.build(rig, {
    name: "hops",
    verb: "travel",
    length: last + 0.3,
    contact: last,
    contacts: lands.map((land) => ({ t: land.t, by: "bottom", target: "floor", at: land.at, kind: "land" })),
    keys: [{ t: 0, model: actor.model }, ...lands.flatMap((land) => landing(rig, actor, land.t))],
    spots: [{ t: 0, at: spec.from }, ...lands.map((land, i) => ({ t: land.t - hop + 0.06, at: land.at, dur: hop - 0.06, arc: 40 * actor.scale + Math.max(0, (lands[i - 1]?.at.y ?? spec.from.y) - land.at.y) / 2 }))],
    scale: actor.scale,
    // On its floor before it sets off, as each hop lands, and once it is there; in the air between.
    floor: (t) => (t < 0.16 ? spec.from.y : t >= last ? spec.to.y : landed(t)?.at.y),
    sparks: lands.map((land) => ({ kind: "dust" as const, t: land.t, life: 0.3, at: land.at, size: 30 * actor.scale })),
    seed: actor.seed
  })
}

/**
 * Hop onto a target's top and press it down: the body's bottom lands on the point, the top's middle unless it says,
 * holds a hit, and rides the target 4 pixels down and back, as a page's button is pressed.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const press = <M, T extends string>(rig: Engine.Rig<M, T | Parts>, actor: Actor<M>, spec: Specs["press"]): Act.Move<M> => {
  const box = spec.target.box
  const top = { x: spec.at?.x ?? box.x + box.width / 2, y: box.y }
  const tc = 0.5
  const down = (t: number): number => (t < tc ? 0 : 4 * Math.sin(Math.PI * Math.min(1, (t - tc) / 0.3)))
  const origin = { x: top.x, y: box.y + box.height }
  return Engine.build(rig, {
    name: "press",
    verb: "press",
    length: tc + 0.6,
    contact: tc,
    contacts: [{ t: tc, by: "bottom", target: spec.target.id, at: top, kind: "press" }],
    keys: [{ t: 0, model: actor.model }, ...landing(rig, actor, tc)],
    spots: [{ t: 0, at: spec.from }, { t: 0.1, at: top, dur: tc - 0.1, arc: Math.max(40 * actor.scale, spec.from.y - top.y + 30 * actor.scale) }],
    scale: actor.scale,
    shift: (t) => ({ x: 0, y: down(t) }),
    floor: (t) => (t < 0.1 ? spec.from.y : t >= tc ? top.y + down(t) : undefined),
    targets: (t) => [{ t, target: spec.target.id, dx: 0, dy: down(t), sx: 1, sy: 1, rotate: 0, origin }],
    sparks: [{ kind: "burst", t: tc, life: 0.25, at: top, size: 40 * actor.scale }],
    freezes: [{ t: tc, hold: 0.067, shake: 1.5 }],
    seed: actor.seed
  })
}

/**
 * Touch a target with the corner, standing on the floor: the body tips over its leading bottom edge until the corner
 * is as high as the point, its near side's middle unless it says, and slides across to it, then lets go. A point
 * higher than the corner reaches upright, or lower than it reaches tipped as far as the rig lets, is touched no nearer.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const poke = <M, T extends string>(rig: Engine.Rig<M, T | Parts>, actor: Actor<M>, spec: Specs["poke"]): Act.Move<M> => {
  const box = spec.target.box
  const at = spec.at ?? { x: spec.from.x <= box.x + box.width / 2 ? box.x : box.x + box.width, y: box.y + box.height / 2 }
  const floor = spec.floor ?? spec.from.y
  const tc = 0.6
  const toward = { x: at.x - spec.from.x, y: 0 }
  const weight = (t: number): number => (t < tc ? out(Math.max(0, (t - 0.15) / (tc - 0.15))) : 1 - Math.max(0, Math.min(1, (t - tc - 0.25) / 0.3)))
  return Engine.build(rig, {
    name: "poke",
    verb: "poke",
    length: tc + 0.7,
    contact: tc,
    contacts: [{ t: tc, by: "corner", target: spec.target.id, at, kind: "poke", toward }],
    keys: [{ t: 0, model: actor.model }],
    spots: [{ t: 0, at: { x: spec.from.x, y: floor } }],
    scale: actor.scale,
    pin: (t) => (t < 0.15 ? undefined : { by: "corner", at, floor, toward, weight: weight(t) }),
    floor: () => floor,
    sparks: [{ kind: "burst", t: tc, life: 0.2, at, size: 24 * actor.scale }],
    freezes: [{ t: tc, hold: 0.05, shake: 1 }],
    seed: actor.seed
  })
}

/**
 * The verbs any body acts through its rig alone, as a body: `travel`, `press` and `poke`.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const body = <M, T extends string>(rig: Engine.Rig<M, T | Parts>): Body<Actor<M>, M, Act.Frame<M>, Act.Touched, "travel" | "press" | "poke"> => ({
  travel: (actor, spec) => travel(rig, actor, spec),
  press: (actor, spec) => press(rig, actor, spec),
  poke: (actor, spec) => poke(rig, actor, spec)
})
