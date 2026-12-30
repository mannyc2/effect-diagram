// One page with a drawing on it that fits a phone and a desktop, in light and in dark, with no script and no server:
// the page is a string to write to a file.
import * as Diagram from "effect-diagram/Diagram"
import { geist } from "effect-diagram/fonts/geist"
import * as Look from "effect-diagram/Look"
import * as Svg from "effect-diagram/Svg"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Visual from "effect-diagram/Visual"
import * as Effect from "effect/Effect"

const refund: Flowchart = {
  title: "A refund",
  description: "A refund from the request to the money: in the window it is paid, after it a person decides.",
  nodes: [
    { id: "asks", label: "Customer asks for a refund", shape: "stadium" },
    { id: "window", label: "Within 30 days?", shape: "diamond" },
    { id: "pay", label: "Pay it back to the card" },
    { id: "person", label: "Support looks at the order" },
    { id: "no", label: "Say no, and why" }
  ],
  edges: [
    { from: "asks", to: "window" },
    { from: "window", to: "pay", label: "yes" },
    { from: "window", to: "person", label: "no" },
    { from: "person", to: "pay", label: "fair" },
    { from: "person", to: "no", label: "too late" }
  ]
}

// Every form the diagram takes from the narrowest room to the widest, each with the width it starts at (`from`).
export const forms = Diagram.responsive(Flowchart, refund, { min: 320, max: 1080 })

// `Svg.responsive` writes them all into one element and shows the one its room fits. `scheme: "auto"` follows the
// reader's light or dark. `font` puts the letters in the page: without them the reader's own font stands in.
export const figure = Effect.map(forms, (drawings) => Svg.responsive(drawings, { scheme: "auto", font: geist }))

// The page's own colours are the drawing's: a look names its canvas and its text for light and for dark.
const { light } = Look.standard
const dark = Look.standard.dark ?? light
export const page = Effect.map(figure, (drawn) =>
  `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>A refund</title>
<style>
  :root { color-scheme: light dark }
  body { margin: 0 auto; max-width: 1080px; padding: 24px 16px; font: 16px/1.5 system-ui, sans-serif;
    background: light-dark(${light.canvas}, ${dark.canvas}); color: light-dark(${light.text}, ${dark.text}) }
</style>
<h1>How a refund goes</h1>
${drawn}
</html>
`)

// A graphic of your own has no forms to find, so you say what a narrow room gets: here a column in place of a row.
const step = (n: number, words: string) =>
  Visual.text(`${n}. ${words}`, { size: 15, maxWidth: 220 }).pipe(
    Visual.pad({ x: 16, y: 12 }),
    Visual.withBackdrop(Visual.rect({ radius: 10, fill: "surface", stroke: "border" }))
  )
const steps = [step(1, "Find the order number"), step(2, "Write to support"), step(3, "Get the money in five days")]

export const graphic = Effect.all([
  Effect.map(Visual.compile(Visual.column(steps, { gap: 12 })), (scene) => ({ from: 0, scene })),
  Effect.map(Visual.compile(Visual.row(steps, { gap: 24, align: "center" })), (scene) => ({ from: 720, scene }))
], { concurrency: 1 }).pipe(Effect.map((drawings) => Svg.responsive(drawings, { scheme: "auto", font: geist })))
