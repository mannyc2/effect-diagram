/**
 * A flowchart laid out, drawn and checked as its type does it, now that the stages that do it (`Arrange`, `Layout`,
 * `Scene`, `Check`) are the package's own: `Flowchart.drawing` lays a diagram out by the layout its model names and
 * gives the scene of its boxes and curves, `Flowchart.check` finds everything wrong with it, and `mended` makes the
 * change each problem carries, as a fix makes it.
 */
import { JsonPatch, Result, Schema } from "effect"
import type { Mark, Problem, Type } from "effect-diagram"
import { TestPicture } from "effect-diagram/testing"
import { Flowchart } from "effect-diagram/types"

/** A drawing's scene: its boxes, its lines' curves and arrowheads, its frames, headers and bands, and its marks. */
export type Scene = Flowchart.Drawing["scene"]

/** The diagram laid out as its type lays it out, by the layout it names, where the test expects it to be drawn. */
export const drawn = (diagram: Flowchart.Model, options?: Type.Drawing): Flowchart.Drawing => Result.getOrThrow(Flowchart.drawing(diagram, options))

/** The diagram laid out by the layout given, in place of the one it names. */
export const drawnBy = (diagram: Flowchart.Model, layout: Flowchart.Placing, options?: Type.Drawing): Flowchart.Drawing =>
  drawn({ ...diagram, layout }, options)

/** The box the scene draws a node in, by the node's id, or `TestPicture.NONE` where it draws none. */
export const boxOf = (scene: Scene, id: string): TestPicture.Box => scene.nodes.find((node) => node.id === id)?.box ?? TestPicture.NONE

/** A drawing's own marks as a picture under its diagram's title: what the type's `draw` starts from, before its legend, tones and words. */
export const pictureOf = (drawing: Flowchart.Drawing): Mark.Picture => ({
  title: drawing.diagram.title,
  width: drawing.scene.width,
  height: drawing.scene.height,
  marks: drawing.scene.marks
})

/**
 * The box a flowchart's pinned, flow and along layouts give a node they have no size for. The type sizes such a node
 * by its words instead, so a test that states where boxes of this size go gives the layout this `node`.
 */
export const BOX = { width: 196, height: 56 } as const

/** Each problem as its code and the path it points at. */
export const said = (problems: ReadonlyArray<Problem.Problem>): ReadonlyArray<string> => problems.map((problem) => `${problem.code} ${problem.path}`)

/** What the flowchart's check finds in the diagram, each as its code and path. */
export const codes = (diagram: Flowchart.Model): ReadonlyArray<string> => said(Flowchart.check(diagram))

/** The diagram with each problem's change made in turn, as Effect's JsonPatch applies it, and read as a flowchart again. */
export const mended = (diagram: Flowchart.Model, problems: ReadonlyArray<Problem.Problem>): Flowchart.Model =>
  Schema.decodeUnknownSync(Flowchart.Model)(
    JsonPatch.apply(problems.flatMap((problem) => (problem.change === undefined ? [] : [problem.change])), diagram as Schema.Json)
  )
