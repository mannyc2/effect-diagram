/**
 * A kit's drawing compiled through the public `Visual`: each part a node at its box, its marks one bulk leaf
 * (`Visual.marks`) in the part's own coordinates, the nodes on a canvas in drawing order, and `Visual.compileSync`
 * placing them. A part's box is its layout's where the type has one (a track solver's box for a column or a lifeline,
 * a chart's plot), else the bounds of its own marks; a run of marks with no part is the frame's, at the origin.
 *
 * The marks come back where they were drawn and in the same order (consecutive marks of one part are one leaf, so the
 * order across parts holds), so the scene is the one the kit drew; what changes is that every mark reaches it through
 * a node `Visual` placed. `placedShare` says how many were placed by a layout's box rather than by their own bounds.
 *
 * @since 1.0.0
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Result from "effect/Result"

/** What a run of marks is keyed by: its part, else the frame. */
const FRAME = "~frame"

/** A run of consecutive marks of one part (the frame's when they have none). */
interface Run {
  readonly part: string
  readonly marks: Array<Scene.Mark>
}

const runsOf = (marks: ReadonlyArray<Scene.Mark>): Array<Run> => {
  const runs: Array<Run> = []
  for (const m of marks) {
    const part = m.part ?? FRAME
    const last = runs.at(-1)
    if (last?.part === part) last.marks.push(m)
    else runs.push({ part, marks: [m] })
  }
  return runs
}

/** How a kit's drawing lays out: the box of a part its layout placed (a solver's), none for the rest. */
export type Boxes = (part: string) => Scene.Box | undefined

/** A part's node: its marks in its own coordinates as one bulk leaf, at its box. */
const nodeOf = (type: string, part: string, box: Scene.Box, marks: ReadonlyArray<Scene.Mark>): Visual.Visual<"sync"> =>
  Visual.marks<Scene.Mark>({
    key: `${type}/${part}`,
    version: 1,
    size: { width: Math.max(0, box.width), height: Math.max(0, box.height) },
    data: Array.map(marks, (m) => Scene.move(m, { x: -box.x, y: -box.y })),
    encode: (m: Scene.Mark) => m
  }).pipe(Visual.place({ x: box.x, y: box.y }))

/** A drawing as a visual: a node per run of each part's marks, at the part's box, on a canvas in drawing order. */
export const visualOf = (
  type: string,
  marks: ReadonlyArray<Scene.Mark>,
  boxes?: Boxes | undefined
): Visual.Visual<"sync"> => {
  const own = new Map<string, Scene.Box>()
  const boxOf = (part: string): Scene.Box => {
    const given = part === FRAME ? undefined : boxes?.(part)
    if (given !== undefined) return given
    if (part === FRAME) return { x: 0, y: 0, width: 0, height: 0 }
    const known = own.get(part)
    if (known !== undefined) return known
    const box = Scene.bounds(Array.filter(marks, (m) => m.part === part))
    own.set(part, box)
    return box
  }
  return Visual.canvas(Array.map(runsOf(marks), (r) => nodeOf(type, r.part, boxOf(r.part), r.marks)))
}

/**
 * The marks a kit drew, compiled through the public `Visual` (`visualOf`, then `Visual.compileSync` with the look and
 * the measure): where they were drawn, in the same order.
 */
export const compose = (
  type: string,
  marks: ReadonlyArray<Scene.Mark>,
  env: { readonly look: Look.Look; readonly measure: Text.Measure },
  boxes?: Boxes | undefined
): ReadonlyArray<Scene.Mark> =>
  Result.getOrThrow(Visual.compileSync(visualOf(type, marks, boxes), { look: env.look, measure: env.measure })).marks

/** Of a drawing's marks, how many a layout's box placed (the type's solver), and how many in all. */
export const placedShare = (
  marks: ReadonlyArray<Scene.Mark>,
  boxes?: Boxes | undefined
): { readonly placed: number; readonly all: number } => ({
  placed: Array.countBy(marks, (m) => m.part !== undefined && boxes?.(m.part) !== undefined),
  all: marks.length
})
