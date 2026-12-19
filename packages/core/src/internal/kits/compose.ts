/**
 * A kit's drawing compiled through the public `Visual`: each part a node, its marks one bulk leaf (`Visual.marks`),
 * the nodes on a canvas in drawing order, and `Visual.compile` placing them. A part a layout placed (a track
 * solver's box for a column or a lifeline) is a node at that box, its marks in its own coordinates; a part the type
 * placed itself (a chart's scales) is a node at the origin as far as its marks reach, as is the frame (no part).
 *
 * The marks come back where they were drawn and in the same order (consecutive marks of one part are one leaf, so the
 * order across parts holds), so the scene is the one the kit drew; what changes is that every mark reaches it through
 * a node `Visual` placed. `placedShare` says how many were placed by a layout's box rather than by their own bounds.
 *
 * @since 1.0.0
 */
import type * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"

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

/** A part's node: its marks in its own coordinates as one bulk leaf, at its box (marks at the origin move not). */
const nodeOf = (type: string, part: string, box: Scene.Box, marks: ReadonlyArray<Scene.Mark>): Visual.Visual =>
  Visual.marks<Scene.Mark>({
    key: `${type}/${part}`,
    version: 1,
    size: { width: Math.max(0, box.width), height: Math.max(0, box.height) },
    data: box.x === 0 && box.y === 0 ? marks : Array.map(marks, (m) => Scene.move(m, { x: -box.x, y: -box.y })),
    encode: (m: Scene.Mark) => m
  }).pipe(Visual.place({ x: box.x, y: box.y }))

/**
 * A drawing as a visual: a node per run of each part's marks on a canvas in drawing order, at the part's box where a
 * layout placed it, else at the origin as far as its marks reach (the type placed them itself, in its own coordinates).
 */
export const visualOf = (
  type: string,
  marks: ReadonlyArray<Scene.Mark>,
  boxes?: Boxes
): Visual.Visual => {
  const runs = runsOf(marks)
  // Each part's box, asked once: the layout's, else none yet, and its marks gathered for their reach.
  const given = new Map<string, Scene.Box | undefined>()
  const loose = new Map<string, Array<Scene.Mark>>()
  for (const r of runs) {
    if (!given.has(r.part)) given.set(r.part, r.part === FRAME ? undefined : boxes?.(r.part))
    if (given.get(r.part) !== undefined) continue
    const list = loose.get(r.part)
    if (list === undefined) loose.set(r.part, [...r.marks])
    else for (const m of r.marks) list.push(m)
  }
  const reached = new Map<string, Scene.Box>()
  const boxOf = (part: string): Scene.Box => {
    const box = given.get(part) ?? reached.get(part)
    if (box !== undefined) return box
    const reach = Scene.bounds(loose.get(part) ?? [])
    const at = { x: 0, y: 0, width: reach.x + reach.width, height: reach.y + reach.height }
    reached.set(part, at)
    return at
  }
  return Visual.canvas(Array.map(runs, (r) => nodeOf(type, r.part, boxOf(r.part), r.marks)))
}

/**
 * The marks a kit drew, compiled through the public `Visual` (`visualOf`, then `Visual.compile` with the look and
 * the measure): where they were drawn, in the same order.
 */
export const compose = (
  type: string,
  marks: ReadonlyArray<Scene.Mark>,
  { look, measure }: { readonly look: Look.Look; readonly measure: Text.Measure },
  boxes?: Boxes
): Effect.Effect<ReadonlyArray<Scene.Mark>, Solver.LayoutError> =>
  Effect.map(Visual.compile(visualOf(type, marks, boxes), { look, measure }), (scene) => scene.marks)

/** Of a drawing's marks, how many a layout's box placed (the type's solver), and how many in all. */
export const placedShare = (
  marks: ReadonlyArray<Scene.Mark>,
  boxes?: Boxes
): { readonly placed: number; readonly all: number } => ({
  placed: Array.countBy(marks, (m) => m.part !== undefined && boxes?.(m.part) !== undefined),
  all: marks.length
})
