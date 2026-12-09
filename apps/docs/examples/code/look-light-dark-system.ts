// One drawing, painted three ways. A scene carries both palettes, light and dark, as colour tokens; the writer
// picks one (`scheme: "light"` or `"dark"`) or leaves it to the reader (`"auto"`: each colour a CSS `light-dark()`,
// so the page's `color-scheme` and the reader's setting decide). Nothing is laid out again for either.
import * as Svg from "effect-diagram/Svg"
import * as Option from "effect/Option"
import * as String from "effect/String"
import { at, prepareExample } from "../../src/draw.ts"
import render from "../flowchart-format-render.ts"

export const { scene } = at(prepareExample(render), 390)

export const svg = {
  light: Svg.write(scene, { scheme: "light" }),
  dark: Svg.write(scene, { scheme: "dark" }),
  auto: Svg.write(scene, { scheme: "auto" })
}

/** An SVG's marks with their colours and the names that hash them taken out: where everything is drawn. */
export const marks = (svg: string): string => {
  const start = Option.getOrElse(String.indexOf(svg, "</style>"), () => 0)
  return String.replace(String.slice(svg, start), /#[0-9a-f]{3,8}\b|\bed[0-9a-z]{7}-/gi, "")
}
