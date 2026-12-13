/**
 * A live timeline's state (tree-shaken away on pages that only use `Transition.between`): steps appended while it plays
 * or cutting in on it, and each step's start, arrival and finish as events. `Motion.live` adds the clock.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import { isSpring } from "./curve.ts"
import type * as Motion from "./motionTypes.ts"
import { centre } from "./pair.ts"
import { spring } from "./spring.ts"
import { type Placed, timeline, type WrapFirst } from "./timeline.ts"
import { retimed } from "./tween.ts"

/** Carries pre-interrupt mark velocity through a critically damped spring on `interrupt` (#21). */
const carrySpring = (prev: Scene.Scene, dt: number): WrapFirst => (tr) => {
  if (tr.durationMs <= 0 || dt <= 0) return tr
  const frequency = 9 / (2 * Math.PI * (tr.durationMs / 1000))
  const byPrev = new Map(Array.map(prev.marks, (m) => [m.id, m] as const))
  const byFrom = new Map(Array.map(tr.from.marks, (m) => [m.id, m] as const))
  const vOf = (id: string) => {
    const [p, f] = [byPrev.get(id), byFrom.get(id)]
    if (p === undefined || f === undefined) return undefined
    const [cp, cf] = [centre(p), centre(f)]
    const [vx, vy] = [((cf.x - cp.x) * 1000) / dt, ((cf.y - cp.y) * 1000) / dt]
    return vx === 0 && vy === 0 ? undefined : { vx, vy }
  }
  const vels = new Map<string, { readonly vx: number; readonly vy: number }>()
  for (const m of tr.to.marks) {
    const v = vOf(m.id)
    if (v !== undefined) vels.set(m.id, v)
  }
  if (vels.size === 0) return tr
  return retimed(tr, (t) => {
    const sc = tr.sample(t)
    if (t <= 0 || t >= tr.durationMs) return sc
    // Critically damped impulse response: x_vel(t) = v0 * t * exp(-w * t), read via `spring()`.
    const k = spring({ value: 0, velocity: 1, target: 0, frequency, damping: 1 }, t, 0).value
    return k === 0 ? sc : {
      ...sc,
      marks: Array.map(sc.marks, (m) => {
        const v = vels.get(m.id)
        return v === undefined ? m : Scene.move(m, { x: v.vx * k, y: v.vy * k })
      })
    }
  })
}

/** The state behind `Motion.live`: every method takes the time now (ms), so the clock stays outside. */
export const player = (first: ReadonlyArray<Motion.Step>, options: Motion.TimelineOptions = {}) => {
  let count = 0
  const number = (steps: ReadonlyArray<Motion.Step>) => Array.map(steps, (step) => ({ step, index: count++ }))
  let [steps, closed, origin] = [number(first), false, 0]
  let base: Scene.Scene | undefined
  let wrapFirst: WrapFirst | undefined
  let t0: number | undefined
  let made: Placed | undefined
  const told = new Set<string>()
  const shown = (): ReadonlyArray<Motion.Step> => (base === undefined ? [] : [{ _tag: "Show", scene: base }])
  const run = () => (made ??= timeline([...shown(), ...Array.map(steps, (s) => s.step)], options, undefined, wrapFirst))
  const finished = (now: number) => t0 !== undefined && now >= t0 + run().duration
  const due = (now: number): Array<Motion.LiveEvent> => {
    const [start, shift] = [t0, shown().length]
    if (start === undefined) return []
    const out: Array<Motion.LiveEvent> = []
    Array.forEach(steps, ({ index, step }, k) => {
      const w = run().windows[k + shift] ?? { start: Infinity, end: Infinity }
      const put = (at: number, tag: Motion.LiveEvent["_tag"]) => {
        if (start + at > now || told.has(`${index} ${tag}`)) return
        told.add(`${index} ${tag}`)
        const time = start + at - origin
        out.push(
          tag === "Finished" ? { _tag: tag, step: index, time, interrupted: false } : { _tag: tag, step: index, time }
        )
      }
      put(w.start, "Started")
      put(step._tag === "Hold" ? w.start : w.end, "Arrived")
      put(w.end, "Finished")
    })
    return out.sort((a, b) => a.time - b.time)
  }
  const restart = (now: number, scene: Scene.Scene, next: ReadonlyArray<Motion.Step>, wrap?: WrapFirst) => {
    told.clear()
    ;[base, wrapFirst, t0, steps, made] = [scene, wrap, now, number(next), undefined]
  }
  return {
    closed: () => closed,
    finished,
    close: () => {
      closed = true
    },
    append: (more: ReadonlyArray<Motion.Step>, now: number): Array<Motion.LiveEvent> => {
      if (closed || more.length === 0) return []
      if (finished(now)) {
        const events = due(now)
        restart(now, run().at(run().duration, false), more)
        return events
      }
      ;[steps, made] = [[...steps, ...number(more)], undefined]
      return []
    },
    interrupt: (more: ReadonlyArray<Motion.Step>, now: number): Array<Motion.LiveEvent> => {
      if (closed) return []
      const [start, events] = [t0, due(now)]
      if (start === undefined) [steps, made] = [number(more), undefined]
      else {
        const cut = Array.filter(steps, (s) => told.has(`${s.index} Started`) && !told.has(`${s.index} Finished`))
        const wasSpring = Array.some(cut, (s) => s.step._tag === "Show" && isSpring(s.step.transition?.curve))
        for (const { index } of cut) {
          told.add(`${index} Finished`)
          events.push({ _tag: "Finished", step: index, time: now - origin, interrupted: true })
        }
        const elapsed = Math.max(0, now - start)
        const h = Math.min(1, elapsed)
        const nextSpring = more[0]?._tag === "Show" && isSpring(more[0].transition?.curve)
        const wrap = (wasSpring || nextSpring) && more[0]?._tag === "Show" && h > 0
          ? carrySpring(run().at(elapsed - h, false), h)
          : undefined
        restart(now, run().at(elapsed, false), more, wrap)
      }
      return events
    },
    frame: (now: number) => {
      const start = t0 ?? now
      if (t0 === undefined) [t0, origin] = [now, now]
      return { scene: run().at(Math.min(now - start, run().duration)), events: due(now), finished: finished(now) }
    }
  }
}
