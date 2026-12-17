/**
 * Velocity carried through an interrupt (spec 03 §3.6): each mark's rate of change, per channel, read off the scene
 * just before and at the cut, then laid over what plays next as a critically damped impulse, `v · t · e^(−ωt)`: zero
 * at the cut (no jump) with slope `v` there (no kink), gone within the settle time. Channels: position (the mark's
 * centre), opacity, rotation and scale (its pose), and colour (its fill, in OKLab). Each is read as drawn, through
 * the groups the mark sits in (not the camera): a mark a step animates moves in the group made to hold it, and that
 * motion is the mark's. A velocity is laid back on a mark in its own space, taken there once at the cut.
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"

/** A mark's channels as numbers: x, y, opacity, rotation, scale, and its fill's L, a and b (when it has a colour). */
export type Channels = ReadonlyArray<number>

/** Where each channel sits in `Channels`. */
const AT = { x: 0, y: 1, opacity: 2, rotate: 3, scale: 4, l: 5, a: 6, b: 7 } as const

/** A channel of a velocity, 0 when it has none. */
const read = (v: Channels, channel: keyof typeof AT): number => v[AT[channel]] ?? 0

const scaleOf = (
  s: Scene.Pose["scale"]
): number => (s === undefined ? 1 : typeof s === "number" ? s : (s[0] + s[1]) / 2)

/** A fill in OKLab, when it is one. */
const labOf = (fill: string | undefined) => (fill === undefined ? Option.none() : Color.toOklab(fill))

/** Where a mark's own space lies in the drawing: its groups' map, their opacity, and the turn and scale of the map. */
interface Held {
  readonly map: Scene.Matrix
  readonly opacity: number
  readonly turn: number
  readonly scale: number
}

const FREE: Held = { map: [1, 0, 0, 1, 0, 0], opacity: 1, turn: 0, scale: 1 }

/** The scene without its camera: a camera's motion is the view's, not any mark's. */
const uncamera = (scene: Scene.Scene): Scene.Scene => {
  if (scene.camera === undefined) return scene
  const { camera: _camera, ...rest } = scene
  return rest
}

/** How the groups a mark sits in place it (`scene` without its camera). */
const heldIn = (scene: Scene.Scene, m: Scene.Mark): Held => {
  if (m.group === undefined) return FREE
  const map = Scene.worldTransform(scene, { ...m, transform: undefined, pose: undefined })
  const det = map[0] * map[3] - map[1] * map[2]
  return {
    map,
    opacity: Scene.effectiveOpacity(scene, { ...m, paint: { ...m.paint, opacity: 1 } }),
    turn: (Math.atan2(map[1], map[0]) * 180) / Math.PI,
    scale: Math.sqrt(Math.abs(det))
  }
}

/** A mark's channels as drawn (`scene` without its camera). */
const channelsIn = (scene: Scene.Scene, m: Scene.Mark): Channels => {
  const c = Geometry.center(Scene.bounds([m]))
  const h = heldIn(scene, m)
  const [a, b, cc, d, e, f] = h.map
  return [
    a * c.x + cc * c.y + e,
    b * c.x + d * c.y + f,
    (m.paint?.opacity ?? 1) * h.opacity,
    (m.pose?.rotate ?? 0) + h.turn,
    scaleOf(m.pose?.scale) * h.scale,
    ...Option.match(labOf(m.paint?.fill), { onNone: () => [], onSome: (lab) => [lab[0], lab[1], lab[2]] })
  ]
}

/** Each mark's velocity per second at `b`, from the scene `h` ms before (`a`); marks still or not in both left out. */
export const velocities = (a: Scene.Scene, b: Scene.Scene, h: number): ReadonlyMap<string, Channels> => {
  const out = new Map<string, Channels>()
  if (!(h > 0)) return out
  const sa = uncamera(a)
  const sb = uncamera(b)
  const before = new Map(Array.map(sa.marks, (m) => [m.id, channelsIn(sa, m)] as const))
  for (const m of sb.marks) {
    const x = before.get(m.id)
    const y = channelsIn(sb, m)
    if (x === undefined || x.length !== y.length) continue
    const v = Array.map(y, (n, k) => ((n - (x[k] ?? n)) * 1000) / h)
    if (Array.some(v, (n) => n !== 0 && globalThis.Number.isFinite(n))) out.set(m.id, v)
  }
  return out
}

/** The impulse's share at `t` ms after the cut, in seconds of velocity: `t · e^(−ωt)`, ω from the settle time. */
export const impulse = (t: number, settleMs: number): number => {
  if (!(t > 0) || !(settleMs > 0)) return 0
  const s = t / 1000
  return s * Math.exp(-(9 / (settleMs / 1000)) * s)
}

/** A fill carried `k` along its velocity in OKLab (`v[5..7]`), when it has one. */
const carriedFill = (fill: string | undefined, v: Channels, k: number): { readonly fill?: string } =>
  Option.match(v.length < 8 ? Option.none() : labOf(fill), {
    onNone: () => ({}),
    onSome: (lab) => ({
      fill: Color.fromOklab(lab[0] + read(v, "l") * k, lab[1] + read(v, "a") * k, lab[2] + read(v, "b") * k, lab[3])
    })
  })

/**
 * A mark carried `k` along its velocity in its own space: moved, faded, turned, scaled and recoloured. Its opacity is
 * held at 0 below only: past 1 it is what its group is to take on (`lifted`).
 */
const carryMark = (m: Scene.Mark, v: Channels, k: number): Scene.Mark => {
  const vx = read(v, "x")
  const vy = read(v, "y")
  const vo = read(v, "opacity")
  const vr = read(v, "rotate")
  const vs = read(v, "scale")
  const moved = vx === 0 && vy === 0 ? m : Scene.move(m, { x: vx * k, y: vy * k })
  const opacity = Math.max(0, (m.paint?.opacity ?? 1) + vo * k)
  const paint = { ...moved.paint, ...(vo === 0 ? {} : { opacity }), ...carriedFill(m.paint?.fill, v, k) }
  const pose = vr === 0 && vs === 0
    ? moved.pose
    : { ...moved.pose, rotate: (moved.pose?.rotate ?? 0) + vr * k, scale: scaleOf(moved.pose?.scale) + vs * k }
  return { ...moved, paint, ...(pose === undefined ? {} : { pose }) }
}

const per = (n: number, by: number): number => (Math.abs(by) > 1e-9 ? n / by : 0)

/** Where the `i`th mark's centre is drawn once the mark is moved `(x, y)` in its own space. */
const centreMoved = (scene: Scene.Scene, i: number, m: Scene.Mark, x: number, y: number): Scene.Point => {
  const moved = Scene.move(m, { x, y })
  const c = channelsIn({ ...scene, marks: Array.map(scene.marks, (n, j) => (j === i ? moved : n)) }, moved)
  return { x: c[0] ?? 0, y: c[1] ?? 0 }
}

/**
 * A velocity as drawn taken into the `i`th mark's own space, where `carried` lays it: a move found by moving the mark
 * a pixel each way (a group posed about its box moves its origin with what it holds), opacity and scale less the
 * groups' share, colour as it is.
 */
const ownVelocity = (scene: Scene.Scene, i: number, m: Scene.Mark, v: Channels): Channels => {
  const h = heldIn(scene, m)
  const at = centreMoved(scene, i, m, 0, 0)
  const ex = centreMoved(scene, i, m, 1, 0)
  const ey = centreMoved(scene, i, m, 0, 1)
  const a = ex.x - at.x
  const b = ex.y - at.y
  const c = ey.x - at.x
  const d = ey.y - at.y
  const det = a * d - b * c
  const vx = read(v, "x")
  const vy = read(v, "y")
  return [
    per(d * vx - c * vy, det),
    per(a * vy - b * vx, det),
    per(read(v, "opacity"), h.opacity),
    read(v, "rotate"),
    per(read(v, "scale"), h.scale),
    ...v.slice(AT.l)
  ]
}

/** Velocities as drawn, by mark id, each taken into its mark's own space in `scene` (a mark in no group as it is). */
export const ownVelocities = (
  scene: Scene.Scene,
  velocity: ReadonlyMap<string, Channels>
): ReadonlyMap<string, Channels> => {
  const flat = uncamera(scene)
  const out = new Map<string, Channels>()
  for (const [i, m] of flat.marks.entries()) {
    const v = velocity.get(m.id)
    if (v !== undefined) out.set(m.id, m.group === undefined ? v : ownVelocity(flat, i, m, v))
  }
  return out
}

/** A mark's own opacity. */
const ownOpacity = (m: Scene.Mark): number => m.paint?.opacity ?? 1

/**
 * Marks whose carried opacity runs past 1, the rest laid on the group that holds them: a mark a step fades in sits in
 * a group made for it, its own opacity 1 already, so its fade goes on in that group. Each such group takes on the most
 * its marks ran past (up to 1 itself), and every mark in it is taken back by as much, none past 1; a mark in no group
 * stops at 1.
 */
const lifted = (scene: Scene.Scene): Scene.Scene => {
  const by = new Map<string, number>()
  let over = false
  for (const m of scene.marks) {
    if (!(ownOpacity(m) > 1)) continue
    over = true
    if (m.group !== undefined) by.set(m.group, Math.max(by.get(m.group) ?? 1, ownOpacity(m)))
  }
  if (!over) return scene
  const share = new Map<string, number>()
  const groups = Array.map(scene.groups ?? [], (g) => {
    const f = by.get(g.id)
    const base = g.opacity ?? 1
    if (f === undefined || base <= 0) return g
    const opacity = Math.min(1, base * f)
    const factor = opacity / base
    if (!(factor > 0)) return g
    share.set(g.id, factor)
    return { ...g, opacity }
  })
  const marks = Array.map(scene.marks, (m) => {
    const f = m.group === undefined ? undefined : share.get(m.group)
    const own = f === undefined ? ownOpacity(m) : ownOpacity(m) / f
    return own > 1 || f !== undefined ? { ...m, paint: { ...m.paint, opacity: Math.min(1, own) } } : m
  })
  return { ...scene, groups, marks }
}

/** A scene with each mark's carried velocity laid over it at `t` ms after the cut. */
export const carried = (
  scene: Scene.Scene,
  velocity: ReadonlyMap<string, Channels>,
  t: number,
  settleMs: number
): Scene.Scene => {
  const k = t >= settleMs ? 0 : impulse(t, settleMs)
  if (k === 0 || velocity.size === 0) return scene
  return lifted({
    ...scene,
    marks: Array.map(scene.marks, (m) => {
      const v = velocity.get(m.id)
      return v === undefined ? m : carryMark(m, v, k)
    })
  })
}
