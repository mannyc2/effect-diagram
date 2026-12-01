/**
 * The engine a body's moves are built by, over the rig any body gives: key poses that arrive on their times, spots it
 * stands on along a bowed path, a part pinned to a point with the body tipped over its floor until the part is high
 * enough, a part aimed, a look, its breath, freezes on its hits, and what it does to a page as data. A move is a pure
 * function of its own time, so a frame is the same however it is reached.
 *
 * @since 0.1.0
 */
import type { Point } from "../../model/Mark.ts"
import * as Act from "./Act.ts"
import * as Time from "./Time.ts"

/**
 * What a body gives the engine, over its model `M` and the names `T` of its parts that touch: the point of its own
 * picture it stands on (`anchor`); where a part touches, leaning a way (`touch`); a part aimed at a point of its own
 * picture as far as `weight` says, its eyes by `look`, or none where that part is moved by the whole body (`aim`); its
 * numbers set by key (`set`) and read (`get`); two models blended (`mix`); and its breath at a time (`idle`). `tip`
 * names the number that tips it over its leading bottom edge, as far as `most` radians, for a floor's hinge.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Rig<M, T extends string> = Readonly<{
  anchor: (model: M) => Point
  touch: (model: M, by: T, toward?: Point) => Point
  aim: (model: M, by: T | "look", at: Point, weight: number) => M | undefined
  set: (model: M, values: Readonly<Record<string, number>>) => M
  get: (model: M, key: string) => number
  mix: (a: M, b: M, p: number) => M
  idle: (model: M, t: number, options: Readonly<{ seed: number; amount: number }>) => M
  tip: Readonly<{ key: string; most: number }>
}>

/**
 * A key pose: the model it holds, when it starts to arrive, how long it takes, in seconds, and how, as a share of the
 * way at a share of the time.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Key<M> = Readonly<{ t: number; model: M; dur?: number | undefined; ease?: ((p: number) => number) | undefined }>

/**
 * The model at a time from key poses in time order: each arrives over its time from wherever the one before had got
 * to, so nothing jumps, and holds until the next starts. A key with no time takes `dur`, and one with no ease `ease`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const keyed = <M>(mix: (a: M, b: M, p: number) => M, keys: readonly [Key<M>, ...ReadonlyArray<Key<M>>], t: number, defaults: Readonly<{ dur: number; ease: (p: number) => number }>): M => {
  const at = (index: number, time: number): M => {
    const key = keys[index]
    if (key === undefined || index === 0) return keys[0].model
    const u = (time - key.t) / Math.max(1e-6, key.dur ?? defaults.dur)
    if (u >= 1) return key.model
    const from = at(index - 1, key.t)
    return u <= 0 ? from : mix(from, key.model, (key.ease ?? defaults.ease)(u))
  }
  return at(keys.reduce((found, key, index) => (key.t <= t ? index : found), 0), t)
}

/**
 * Where a body stands from a time: the point, how long it takes to get there from the last spot, how high over the
 * straight line the path bows, as a hop's does, and its timing, apart from its path, as Lasseter keyed Luxo Jr.'s hops.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spot = Readonly<{ t: number; at: Point; dur?: number | undefined; arc?: number | undefined; ease?: ((p: number) => number) | undefined }>

/**
 * Where a body stands at a time, from spots in time order, each 0.2 seconds unless it says.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const spotted = (spots: readonly [Spot, ...ReadonlyArray<Spot>], t: number): Point => {
  const at = (index: number, time: number): Point => {
    const spot = spots[index]
    if (spot === undefined || index === 0) return spots[0].at
    const u = (time - spot.t) / Math.max(1e-6, spot.dur ?? 0.2)
    if (u >= 1) return spot.at
    const from = at(index - 1, spot.t)
    if (u <= 0) return from
    const k = spot.ease === undefined ? u : spot.ease(u)
    const arc = spot.arc ?? 0
    return { x: from.x + (spot.at.x - from.x) * k, y: from.y + (spot.at.y - from.y) * k - arc * 4 * k * (1 - k) }
  }
  return at(spots.reduce((found, spot, index) => (spot.t <= t ? index : found), 0), t)
}

/**
 * The one number between `low` and `high` that brings `f` to `goal`, by halving: `f` must fall or rise all the way
 * across, and where the goal is past either end, that end. A tip, a lean or a reach that brings a part to a point.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const solve = (f: (x: number) => number, goal: number, low: number, high: number, near = 1e-5): number => {
  const rising = f(high) >= f(low)
  const below = (x: number): boolean => (rising ? f(x) < goal : f(x) > goal)
  if (!below(low)) return low
  if (below(high)) return high
  let [lo, hi] = [low, high]
  for (let i = 0; i < 60 && hi - lo > near; i++) {
    const mid = (lo + hi) / 2
    if (below(mid)) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/**
 * The first number from `low` toward `high` that brings `f` to `goal`, read at `steps` evenly and halved in the first
 * step that crosses it, so `f` may rise and fall on the way; where no step crosses, the read nearest the goal. The
 * reach `band` reads finds its tip here: a flat box tipped over its leading edge lifts its far corner before it lowers
 * it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const first = (f: (x: number) => number, goal: number, low: number, high: number, steps = 40): number => {
  const xs = Array.from({ length: steps + 1 }, (_, i) => low + ((high - low) * i) / steps)
  const values = xs.map(f)
  for (let i = 0; i < steps; i++) {
    const [a, b] = [values[i] ?? 0, values[i + 1] ?? 0]
    if ((a - goal) * (b - goal) <= 0) return solve(f, goal, xs[i] ?? low, xs[i + 1] ?? high)
  }
  return xs[values.reduce((best, value, i) => (Math.abs(value - goal) < Math.abs((values[best] ?? 0) - goal) ? i : best), 0)] ?? low
}

/**
 * How low and how high `f` goes between `low` and `high`, read at `steps` evenly: the band of points a part reaches.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const band = (f: (x: number) => number, low: number, high: number, steps = 40): Readonly<{ low: number; high: number }> => {
  const values = Array.from({ length: steps + 1 }, (_, i) => f(low + ((high - low) * i) / steps))
  return { low: Math.min(...values), high: Math.max(...values) }
}

/**
 * A part held on a point of the scene, as far as `weight` says: the body moved so the part is on it, or the part aimed
 * at it where the rig aims it; with a `floor`, the body kept on its floor and tipped over its leading edge until the
 * part is as high as the point, then moved across, so a corner reaches a link while the body stands; along `x` alone,
 * the body's own height says how high it touches.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Pin<T extends string> = Readonly<{ by: T; at: Point; weight?: number | undefined; toward?: Point | undefined; floor?: number | undefined; most?: number | undefined; axis?: "x" | undefined }>

/**
 * Where a point of a body's own picture is in the scene, standing at a place.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toScene = (anchor: Point, place: Act.Place, point: Point): Point => ({ x: place.x + (point.x - anchor.x) * place.scale, y: place.y + (point.y - anchor.y) * place.scale })

/**
 * Where a point of the scene is in a body's own picture, standing at a place.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const toOwn = (anchor: Point, place: Act.Place, point: Point): Point => ({ x: anchor.x + (point.x - place.x) / place.scale, y: anchor.y + (point.y - place.y) / place.scale })

/**
 * The tip that brings a part, tipped over the leading bottom edge the way `toward` says, to a height over its floor
 * in the scene's pixels: the least tip that does, as a part may rise before it falls; where none does, the tip that
 * comes nearest, none or the rig's most for a part that only falls.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const tipTo = <M, T extends string>(rig: Rig<M, T>, model: M, by: T, toward: Point, height: number, scale: number, most = rig.tip.most): number => {
  const sign = toward.x >= 0 ? 1 : -1
  const heightAt = (tip: number): number => {
    const tipped = rig.set(model, { [rig.tip.key]: -sign * tip })
    return (rig.anchor(tipped).y - rig.touch(tipped, by, toward).y) * scale
  }
  return -sign * first(heightAt, height, 0, most)
}

/**
 * Everything a move is made from, in its own time, before its freezes: its name, verb, length and main touch, its
 * touches, keys and spots, its size in the scene; per time a change to the model, a shift of where it stands, a pin,
 * a look, a floor and how its targets move; the poses they keep after, the marks it leaves, its sparks, freezes and
 * breath. `extra` adds a body's own to each frame, such as what it holds, and its touches may say more, as `C`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Plan<M, T extends string, E extends object = object, C extends Act.Touched = Act.Touched> = Readonly<{
  name: string
  verb: string
  length: number
  contact: number
  contacts: ReadonlyArray<C>
  keys: readonly [Key<M>, ...ReadonlyArray<Key<M>>]
  spots: readonly [Spot, ...ReadonlyArray<Spot>]
  scale: number
  adjust?: ((t: number, model: M) => M) | undefined
  shift?: ((t: number) => Point) | undefined
  pin?: ((t: number) => Pin<T> | undefined) | undefined
  look?: ((t: number) => Point | undefined) | undefined
  floor?: ((t: number) => number | undefined) | undefined
  targets?: ((t: number) => ReadonlyArray<Act.TargetPose>) | undefined
  after?: ReadonlyArray<Act.TargetPose> | undefined
  marks?: ReadonlyArray<Act.Accent> | undefined
  sparks?: ReadonlyArray<Act.Spark> | undefined
  freezes?: ReadonlyArray<Time.Freeze> | undefined
  breath?: number | undefined
  seed?: number | undefined
  extra?: ((t: number) => E) | undefined
}>

/**
 * A move built from its plan over a rig. Its touches and its length are moved later by the holds of the freezes
 * before them, and a touch's own freeze starts on it, so the frame of a touch is the first of its hold, shaken; a
 * kick up lifts the body off its floor for the hold. `keys` are the defaults of a key that gives no time or ease.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const build = <M, T extends string, E extends object = object, C extends Act.Touched = Act.Touched>(rig: Rig<M, T>, plan: Plan<M, T, E, C>, keys: Readonly<{ dur: number; ease: (p: number) => number }> = { dur: 0.09, ease: (p) => p }): Act.Move<M, Act.Frame<M> & E, C> => {
  const placeAt = (t: number, model: M): Act.Place => {
    const spot = spotted(plan.spots, t)
    const shift = plan.shift?.(t) ?? { x: 0, y: 0 }
    const place = { x: spot.x + shift.x, y: spot.y + shift.y, scale: plan.scale }
    const pin = plan.pin?.(t)
    if (pin === undefined || rig.aim(model, pin.by, pin.at, 0) !== undefined) return place
    const w = Math.max(0, Math.min(1, pin.weight ?? 1))
    const now = toScene(rig.anchor(model), place, rig.touch(model, pin.by, pin.toward))
    return { ...place, x: place.x + (pin.at.x - now.x) * w, y: pin.floor !== undefined ? pin.floor : pin.axis === "x" ? place.y : place.y + (pin.at.y - now.y) * w }
  }
  const own = (t: number): Act.Frame<M> & E => {
    const keyedModel = keyed(rig.mix, plan.keys, t, keys)
    const alive = rig.idle(plan.adjust?.(t, keyedModel) ?? keyedModel, t, { seed: plan.seed ?? 0, amount: plan.breath ?? 0.35 })
    const spot = placeAt(t, alive)
    const look = plan.look?.(t)
    const looking = look === undefined ? alive : rig.aim(alive, "look", toOwn(rig.anchor(alive), spot, look), 1) ?? alive
    // A part the rig aims runs out to the pin's point, whatever the body does; one it moves on a floor tips the body.
    const pin = plan.pin?.(t)
    const w = Math.max(0, Math.min(1, pin?.weight ?? 1))
    const aimed = pin === undefined ? undefined : rig.aim(looking, pin.by, toOwn(rig.anchor(looking), spot, pin.at), w)
    const hinged =
      aimed !== undefined ? aimed
      : pin === undefined || pin.floor === undefined ? looking
      : rig.set(looking, { [rig.tip.key]: rig.get(looking, rig.tip.key) + (tipTo(rig, looking, pin.by, pin.toward ?? { x: 1, y: 0 }, pin.floor - pin.at.y, plan.scale, pin.most ?? rig.tip.most) - rig.get(looking, rig.tip.key)) * w })
    const frame: Act.Frame<M> = { t, model: hinged, place: placeAt(t, hinged), floor: plan.floor?.(t), targets: plan.targets?.(t) ?? [], accents: Act.alive(plan.sparks ?? [], t), shake: { x: 0, y: 0 } }
    // A body's own are added to the frame and never stand in for the engine's.
    return Object.assign({}, plan.extra?.(t), frame)
  }
  const remap = Time.frozen(plan.freezes ?? [])
  const length = remap.scene(plan.length)
  // A time a hair from a touch, as sums of times give, is the touch's: what changes on the touch's frame has changed.
  const touches = plan.contacts.map((contact) => contact.t)
  const at = (raw: number): Act.Frame<M> & E => {
    const t = Math.max(0, Math.min(length, raw))
    const frame = own(Time.snap(remap.own(t), touches))
    const { shake, kick } = remap.shaken(t)
    // What it touches shakes with it; a kick up lifts it off its floor for the hold.
    return {
      ...frame,
      t,
      place: { ...frame.place, x: frame.place.x + kick.x, y: frame.place.y + kick.y },
      floor: kick.y < -0.5 ? undefined : frame.floor,
      shake,
      targets: frame.targets.map((pose) => ({ ...pose, t, dx: pose.dx + shake.x, dy: pose.dy + shake.y }))
    }
  }
  return {
    name: plan.name,
    verb: plan.verb,
    length,
    contact: remap.scene(plan.contact),
    contacts: plan.contacts.map((contact) => ({ ...contact, t: remap.scene(contact.t) })),
    start: at(0).place,
    end: at(length).place,
    after: plan.after ?? [],
    marks: plan.marks ?? [],
    at
  }
}
