/**
 * The scene laws: a type's drawings keep to the scene's own algebra. Groups compose (`groupsCompose`): a drawing put
 * in one more group is moved, scaled and faded by it, as `Scene.parts` and `Scene.effectiveOpacity` report it.
 * The geometry laws (`./traceLaws.ts`) hold for any scene: a trace stops on the outline, farthest along
 * (`traceOnBoundary`), moves with the mark's map (`traceAffine`) and is never a point that is not a number
 * (`traceTotal`); the R-tree agrees with a brute force (`indexAgrees`).
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Text from "@effect-diagram/text/Text"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { broken, overModelsWith } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"
import type { LawOptions } from "./models.ts"

export { indexAgrees, traceAffine, traceOnBoundary, traceTotal } from "./traceLaws.ts"

const within = (minimum: number, maximum: number) => Schema.Finite.check(Schema.isBetween({ minimum, maximum }))

/** The group a drawing is put in: a scale on each axis and a move (a box stays a box), and an opacity. */
const Wrap = /*#__PURE__*/ Schema.Struct({
  sx: /*#__PURE__*/ within(0.25, 4),
  sy: /*#__PURE__*/ within(0.25, 4),
  tx: /*#__PURE__*/ within(-1000, 1000),
  ty: /*#__PURE__*/ within(-1000, 1000),
  opacity: /*#__PURE__*/ within(0, 1)
})
type Wrap = typeof Wrap.Type

/** Equal but for `slack` and a millionth of their size, what a map's rounding leaves. */
const near = (a: number, b: number, slack = 0): boolean =>
  Math.abs(a - b) <= slack + 1e-6 * (1 + Math.abs(a) + Math.abs(b))

/**
 * The same box, each edge to the half pixel a curve's box is measured to (`Scene.bounds` cuts a cubic into chords
 * within half a pixel as drawn): half a pixel in the group, and half a pixel out of it, through the group's scale.
 */
const sameBox = (a: Scene.Box, b: Scene.Box, w: Wrap): boolean => {
  const [x, y] = [0.5 * (1 + w.sx), 0.5 * (1 + w.sy)]
  return near(a.x, b.x, x) && near(a.y, b.y, y) && near(a.x + a.width, b.x + b.width, x) &&
    near(a.y + a.height, b.y + b.height, y)
}

const shown = (b: Scene.Box): string =>
  Array.join(Array.map([b.x, b.y, b.width, b.height], (n) => `${Number.round(n, 2)}`), ", ")

/** A box through the group's map. */
const mapped = (b: Scene.Box, w: Wrap): Scene.Box => ({
  x: w.sx * b.x + w.tx,
  y: w.sy * b.y + w.ty,
  width: w.sx * b.width,
  height: w.sy * b.height
})

/** The scene in one more group, outermost, named apart from its own: every mark and group in no group joins it. */
const wrapped = (scene: Scene.Scene, w: Wrap): Scene.Scene => {
  const taken = new Set(Array.map(scene.groups ?? [], (g) => g.id))
  let id = "law"
  while (taken.has(id)) id = `${id}~`
  const root: Scene.Group = { id, transform: [w.sx, 0, 0, w.sy, w.tx, w.ty], opacity: w.opacity }
  return {
    ...scene,
    groups: [root, ...Array.map(scene.groups ?? [], (g) => (g.parent === undefined ? { ...g, parent: id } : g))],
    marks: Array.map(scene.marks, (m) => (m.group === undefined ? { ...m, group: id } : m))
  }
}

/** Why a drawing does not compose with a group around it: a mark's opacity, or a part's box. */
const uncomposed = (scene: Scene.Scene, w: Wrap): Option.Option<string> => {
  const put = wrapped(scene, w)
  const faded = Array.findFirst(
    Array.zip(scene.marks, put.marks),
    ([m, n]) => !near(Scene.effectiveOpacity(put, n), Scene.effectiveOpacity(scene, m) * w.opacity)
  )
  if (Option.isSome(faded)) {
    const [m, n] = faded.value
    return Option.some(
      `${m.id} is drawn at opacity ${Scene.effectiveOpacity(put, n)} in a group of ${w.opacity}, not ${
        Scene.effectiveOpacity(scene, m) * w.opacity
      }`
    )
  }
  const before = new Map(Array.map(Scene.parts(scene), (p) => [p.part, p] as const))
  const after = Scene.parts(put)
  if (after.length !== before.size) return Option.some(`${after.length} parts in the group, not ${before.size}`)
  return Option.map(
    Array.findFirst(after, (p) => {
      const q = before.get(p.part)
      return q === undefined || q.role !== p.role || q.label !== p.label || !sameBox(p.box, mapped(q.box, w), w)
    }),
    (p) => {
      const q = before.get(p.part)
      return q === undefined
        ? `${p.part} is a part only in the group`
        : `${p.part} is at ${shown(p.box)} in the group, not ${shown(mapped(q.box, w))}`
    }
  )
}

/**
 * Groups compose: every mark of a drawing is drawn at an opacity within [0, 1], its own times its groups', and the
 * drawing put in one more group (a scale on each axis, a move and an opacity, drawn from a Schema) has each part's
 * box moved by the group's map (to the half pixel a curve's box is measured to), its role and label kept, and each
 * mark's opacity times the group's. A mark in a group the scene lacks, or groups in a loop, break it. The camera is
 * left out: a group's map is the law.
 */
export const groupsCompose = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  options?: LawOptions
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  overModelsWith(
    "groupsCompose",
    diagram,
    Arbitrary.schema(Wrap),
    { sx: 2, sy: 0.5, tx: 40, ty: -30, opacity: 0.5 },
    ([model, w]) =>
      Effect.gen(function*() {
        const { camera: _camera, ...scene } = (yield* Diagram.drawTotal(diagram, model, { look: options?.look })).scene
        const off = Array.findFirst(scene.marks, (m) => {
          const o = Scene.effectiveOpacity(scene, m)
          return !Number.between(o, { minimum: 0, maximum: 1 })
        })
        if (Option.isSome(off)) {
          const o = Scene.effectiveOpacity(scene, off.value)
          return yield* broken({ model }, `${off.value.id} is drawn at opacity ${o}, outside [0, 1]`)
        }
        const why = uncomposed(scene, w)
        if (Option.isSome(why)) return yield* broken({ model, group: w }, why.value)
      }),
    options
  )
