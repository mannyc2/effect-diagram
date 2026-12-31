/**
 * A look of one's own: chalk on a board. A material with no row here (`metal`, `kraft`) is drawn as `surface`, and a
 * colour of the look's with none (`subtle`) takes the tone as far from the canvas as it is.
 */
import * as Look from "effect-diagram/Look"

export const chalkboard: Look.Look = /*#__PURE__*/ (() =>
  Look.merge(Look.standard, {
    name: "chalkboard",
    light: { ...Look.standard.dark, canvas: "#2f4a3e", text: "#f4f1e6" },
    finish: {
      colors: {
        canvas: { light: "#2f4a3e", dark: "#1c2f27" },
        chalk: { light: "#f4f1e6", dark: "#e6e3d6" },
        yellow: { light: "#f6dc7d", dark: "#ecd173" },
        dust: { light: "#5d776a", dark: "#435a4f" }
      },
      defs: {
        fills: {
          scribble: { _tag: "Pattern", kind: "hatch", size: 6, color: "dust", background: "canvas", strokeWidth: 2 }
        }
      },
      surfaces: {
        surface: [{ fill: "canvas" }, { name: "edge", open: true, stroke: "chalk", strokeWidth: 2, cap: "round" }],
        accent: [{ fill: "scribble" }, { name: "edge", open: true, stroke: "yellow", strokeWidth: 2.5, cap: "round" }],
        canvas: "canvas"
      },
      tones: ["canvas", "scribble", "dust", "chalk"],
      line: { stroke: "chalk", cap: "round", of: { accent: "yellow", grid: "dust" } },
      words: { fill: ["chalk", "canvas"], plate: "canvas" },
      sheet: "canvas"
    }
  }))()
