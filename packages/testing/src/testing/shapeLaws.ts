/**
 * The law of a shape: that whatever scene stands it can count on what it says of itself, its size, its points and its
 * names. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Shape from "@effect-diagram/scene/Shape"
import * as Array from "effect/Array"
import * as Record from "effect/Record"
import type { LawResult } from "./models.ts"

/** How a shape is held to its law. */
export interface ShapeOptions {
  /** How far what it draws may reach past its box, in px: 4 unless given (a line's own width, an ear). */
  readonly spill?: number | undefined
  /** What it may be made of: a word that is none of these fails. Any word passes unless given. */
  readonly materials?: ReadonlyArray<string> | undefined
}

/**
 * A shape draws something, keeps to its box (but for `spill`), has every point it names in it, uses no name twice, and
 * says what it is made of in an app's own words (`materials`). It is drawn on its own, with no look and no runtime.
 */
export const shapeSound = <Anchor extends string>(
  shape: Shape.Shape<Anchor>,
  { materials, spill = 4 }: ShapeOptions = {}
): LawResult => {
  const { height, width } = shape.box
  const failed = (counterexample: unknown, message: string): LawResult => ({
    law: "shapeSound",
    ok: false,
    counterexample,
    message: `${shape.name}: ${message}`
  })
  const scene = Shape.drawn(shape.box, (brush) => brush.place(shape.name, shape, { at: [width / 2, height] }))
  if (scene.marks.length === 0) return failed(shape.name, "it draws nothing")
  // A part is a group: two of one name would be one part, though no mark of theirs has the same name.
  const ids = [...Array.map(scene.marks, (m) => m.id), ...Array.map(scene.groups ?? [], (g) => g.id)]
  const twice = Array.filter(ids, (id, i) => ids.indexOf(id) !== i)
  if (twice.length > 0) return failed(twice, `names used twice: ${Array.join(Array.dedupe(twice), ", ")}`)
  const past = Array.filter(scene.marks, (m) => {
    const b = Scene.boundsOf(scene, [m.id])
    return !(b.x >= -spill && b.y >= -spill && b.x + b.width <= width + spill && b.y + b.height <= height + spill)
  })
  if (past.length > 0) {
    return failed(
      Array.map(past, (m) => m.id),
      `it reaches past its box: ${Array.join(Array.map(past, (m) => m.id), ", ")}`
    )
  }
  const outside = Array.filter(
    Record.toEntries<string, Shape.Shape<string>["anchors"][string]>(shape.anchors),
    ([, [x, y]]) => !(x >= -spill && y >= -spill && x <= width + spill && y <= height + spill)
  )
  if (outside.length > 0) {
    return failed(outside, `points outside its box: ${Array.join(Array.map(outside, ([name]) => name), ", ")}`)
  }
  const unknown = materials === undefined
    ? []
    : Array.filter(scene.marks, (m) => m.made?.of !== undefined && !materials.includes(m.made.of))
  return unknown.length === 0
    ? { law: "shapeSound", ok: true }
    : failed(
      Array.map(unknown, (m) => [m.id, m.made?.of]),
      `made of what is no material: ${Array.join(Array.map(unknown, (m) => `${m.made?.of} (${m.id})`), ", ")}`
    )
}
