// A page that draws a scene it already holds and writes it as SVG, with no diagram type: Scene's constructors, the
// look's tokens and the SVG writer. What every page that writes a scene pays; it holds no effect/Schema.
import * as Look from "effect-diagram/Look"
import * as Scene from "effect-diagram/Scene"
import * as Svg from "effect-diagram/Svg"

/** The marks on a scene of the given size, painted in the standard look, as an SVG string. */
export const svg = (marks: ReadonlyArray<Scene.Mark>, width: number, height: number): string =>
  Svg.write(Scene.repaint(Scene.overlay(Scene.empty(width, height), marks), Look.standard))
