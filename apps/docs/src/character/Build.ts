/**
 * The `draw` verb (R-CHAR-30, 31): a drawn block built part by part, from where the character stands. The verbs that
 * move the character are in `Verbs.ts`; this one, the longest, plays a whole drawing.
 */
import * as Motion from "effect-diagram/Motion"
import * as Scene from "effect-diagram/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import {
  at,
  breathe,
  clamp,
  draw,
  ease,
  FADE,
  isLine,
  lerp,
  type Played,
  R,
  rig,
  roll,
  scene,
  shape,
  type State,
  still,
  touch
} from "./Moves.ts"
import { dot } from "./Shapes.ts"
import { seat, type Stage } from "./Stage.ts"

type Mark = Scene.Mark

/**
 * Builds a drawn block on its layout, which holds still (R-CHAR-30, 31): the block's marks hide, then each part in
 * reading order lands: a node pops off the body as a piece that morphs into its outline, an edge is rolled out
 * along its line; as each lands, its own marks show. Long drawings go faster, to fit `budget` ms.
 */
export const build = (block: string, stage: Stage, from: State, budget = 8000): Played => {
  const targets = Array.flatMap(stage.order(block), (p) => {
    const tg = stage.target(`${block}#${p}`)
    return tg === undefined ? [] : [tg]
  })
  const first = targets[0]
  const lead = first === undefined ? undefined : roll(from, seat(first, R), 600)
  const t0 = lead?.duration ?? 0
  const lengths = Array.map(targets, (tg) => (isLine(tg) ? 120 + Math.min(900, Scene.length(tg.outline) / 0.6) : 460))
  const sum = Number.sumAll(lengths)
  const k = sum > budget ? budget / sum : 1
  const starts: Array<number> = []
  let cursor = t0
  for (const l of lengths) {
    starts.push(cursor)
    cursor += l * k
  }
  const duration = cursor + 200
  const last = targets.at(-1)
  const endAt = last === undefined
    ? at(from)
    : isLine(last)
    ? Scene.pointAt(last.outline, { share: 1 }).point
    : seat(last, R)
  const morphs = Array.map(targets, (tg, i) => {
    if (isLine(tg)) return undefined
    const p = seat(tg, R)
    return Motion.between(scene([dot("ch-piece-0", p.x, p.y - R * 0.2, 6)]), scene([shape("ch-piece-0", tg.outline)]), {
      duration: (lengths[i]! - 140) * k,
      easing: "ease"
    })
  })
  const full = (t: number): ReadonlyArray<Mark> => {
    if (lead !== undefined && t < t0) return lead.frame(t, from.mood)
    const found = Array.findLastIndex(starts, (s) => s <= t)
    if (Option.isNone(found) || t >= cursor) return breathe(endAt, "happy", t)
    const i = found.value
    const tg = targets[i]!
    const local = t - starts[i]!
    if (isLine(tg)) {
      const s = ease(clamp((local - 120 * k) / ((lengths[i]! - 120) * k), 0, 1))
      const p = Scene.pointAt(tg.outline, { share: s }).point
      const trail = shape("ch-trail", Scene.trim(tg.outline, 0, Math.max(0.002, s)))
      return draw({
        x: p.x,
        y: p.y - R * 0.6,
        rig: rig({ squash: -0.1, axis: Math.PI / 2 }, "curious", t),
        spin: s * 6
      }, [trail])
    }
    const p = seat(tg, R)
    const morph = morphs[i]!
    const into = local < 140 * k ? [] : morph.at(local - 140 * k).marks
    const prev = i === 0
      ? seat(first!, R)
      : isLine(targets[i - 1]!)
      ? Scene.pointAt(targets[i - 1]!.outline, { share: 1 }).point
      : seat(targets[i - 1]!, R)
    const q = clamp(local / (140 * k), 0, 1)
    return draw({
      x: lerp(prev.x, p.x, ease(q)),
      y: lerp(prev.y, p.y, ease(q)),
      rig: rig({ squash: -0.12 * Math.sin(q * Math.PI), axis: Math.PI / 2 }, "curious", t)
    }, into)
  }
  const shownAt = Array.map(targets, (_, i) => starts[i]! + lengths[i]! * k)
  const reducedAt = Array.map(targets, (_, i) => t0 + ((cursor - t0) * (i + 1)) / Math.max(1, targets.length))
  const reduced = (t: number): ReadonlyArray<Mark> =>
    t < FADE
      ? breathe(at(from), from.mood, t, [], 1 - t / FADE)
      : t >= duration - FADE
      ? breathe(endAt, "happy", t, [], clamp((t - duration + FADE) / FADE, 0, 1))
      : []
  return {
    duration,
    arrive: t0,
    checks: first === undefined
      ? []
      : [{ mark: "ch-body", mode: "centre", anchor: first.anchor, point: seat(first, R) }],
    at: full,
    reduced,
    end: still(from, endAt),
    touches: [
      touch(0, block, "ch-building"),
      ...Array.map(targets, (tg, i) => touch(shownAt[i]!, tg.anchor, "ch-shown"))
    ],
    reducedTouches: [
      touch(0, block, "ch-building"),
      ...Array.map(targets, (tg, i) => touch(reducedAt[i]!, tg.anchor, "ch-shown"))
    ],
    focus: stage.target(block)?.box
  }
}
