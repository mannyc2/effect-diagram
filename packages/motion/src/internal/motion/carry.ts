/**
 * Velocity carried through an interrupt (spec 03 §3.6): each mark's rate of change, per channel, read off the scene
 * just before and at the cut, then laid over what plays next as a critically damped impulse, `v · t · e^(−ωt)`: zero
 * at the cut (no jump) with slope `v` there (no kink), gone within the settle time. Channels: position (the mark's
 * centre), opacity, rotation and scale (its pose), and colour (its fill, in OKLab).
 */
import * as Color from "@effect-diagram/scene/Color"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import { centre } from "./pair.ts"

/** A mark's channels as numbers: x, y, opacity, rotation, scale, and its fill's L, a and b (when it has a colour). */
export type Channels = ReadonlyArray<number>

const scaleOf = (
  s: Scene.Pose["scale"]
): number => (s === undefined ? 1 : typeof s === "number" ? s : (s[0] + s[1]) / 2)

/** A mark's channels. */
export const channelsOf = (m: Scene.Mark): Channels => {
  const c = centre(m)
  const lab = m.paint?.fill === undefined ? Option.none() : Color.toOklab(m.paint.fill)
  return [
    c.x,
    c.y,
    m.paint?.opacity ?? 1,
    m.pose?.rotate ?? 0,
    scaleOf(m.pose?.scale),
    ...(Option.isSome(lab) ? [lab.value[0], lab.value[1], lab.value[2]] : [])
  ]
}

/** Each mark's velocity per second at `b`, from the scene `h` ms before (`a`); marks still or not in both left out. */
export const velocities = (a: Scene.Scene, b: Scene.Scene, h: number): ReadonlyMap<string, Channels> => {
  const out = new Map<string, Channels>()
  if (!(h > 0)) return out
  const before = new Map(Array.map(a.marks, (m) => [m.id, channelsOf(m)] as const))
  for (const m of b.marks) {
    const [x, y] = [before.get(m.id), channelsOf(m)]
    if (x === undefined || x.length !== y.length) continue
    const v = Array.map(y, (n, k) => ((n - (x[k] ?? n)) * 1000) / h)
    if (Array.some(v, (n) => n !== 0 && Number.isFinite(n))) out.set(m.id, v)
  }
  return out
}

/** The impulse's share at `t` ms after the cut, in seconds of velocity: `t · e^(−ωt)`, ω from the settle time. */
export const impulse = (t: number, settleMs: number): number => {
  if (!(t > 0) || !(settleMs > 0)) return 0
  const s = t / 1000
  return s * Math.exp(-(9 / (settleMs / 1000)) * s)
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
  return {
    ...scene,
    marks: Array.map(scene.marks, (m) => {
      const v = velocity.get(m.id)
      if (v === undefined) return m
      const [vx, vy, vo, vr, vs] = [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0, v[4] ?? 0]
      const moved = vx === 0 && vy === 0 ? m : Scene.move(m, { x: vx * k, y: vy * k })
      const fill = m.paint?.fill
      const lab = fill === undefined || v.length < 8 ? Option.none() : Color.toOklab(fill)
      const opacity = Math.min(1, Math.max(0, (m.paint?.opacity ?? 1) + vo * k))
      const paint = {
        ...moved.paint,
        ...(vo === 0 ? {} : { opacity }),
        ...(Option.isSome(lab)
          ? {
            fill: Color.fromOklab(
              lab.value[0] + (v[5] ?? 0) * k,
              lab.value[1] + (v[6] ?? 0) * k,
              lab.value[2] + (v[7] ?? 0) * k,
              lab.value[3]
            )
          }
          : {})
      }
      const pose = vr === 0 && vs === 0
        ? moved.pose
        : { ...moved.pose, rotate: (moved.pose?.rotate ?? 0) + vr * k, scale: scaleOf(moved.pose?.scale) + vs * k }
      return { ...moved, paint, ...(pose === undefined ? {} : { pose }) }
    })
  }
}
