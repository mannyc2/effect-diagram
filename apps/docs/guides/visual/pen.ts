// A note drawn by hand, with no layout: a box, a coloured bar on its edge, and a paragraph with a command in it.
import * as Look from "effect-diagram/Look"
import * as Pen from "effect-diagram/Pen"
import * as Scene from "effect-diagram/Scene"
import * as Text from "effect-diagram/Text"
import * as Effect from "effect/Effect"

// The bundled face, under the name it has in every look.
const font: Text.Font = { family: "Geist ED", size: 14 }

export const scene = Effect.gen(function*() {
  // Words are measured before they are drawn, by the measure `Text.TextMetrics` prepares for the fonts named.
  const metrics = yield* Text.TextMetrics
  const measure = yield* metrics.prepare([font])
  // One label of three pieces, broken into lines together. A piece names the font and the colour it has of its own.
  const box = measure({
    text: [
      { text: "Run " },
      { text: "bun run ready", font: { weight: 600 }, fill: "accent" },
      { text: " before you push. It checks the types, the tests and every drawing." }
    ],
    font,
    maxWidth: 240,
    wrap: "fill"
  })
  const height = box.height + 2 * 16
  // Marks are painted in the order they are put down. Each says which part it draws, and what it is of that part.
  const pen = Pen.make()
  const fade = pen.fill({
    _tag: "LinearGradient",
    angle: 90,
    stops: [{ offset: 0, color: "#0f766e" }, { offset: 1, color: "#7c3aed" }]
  })
  pen.rect("note", "", [8, 8, 280, height], { fill: "surface", stroke: "border" }, { radius: 8 })
  pen.rect("note", "bar", [8, 20, 4, height - 24], { fill: fade }, { radius: [0, 2, 2, 0] })
  pen.text("note", "words", { box, font, fill: "text" }, [28, 24])
  return Scene.repaint(Scene.modify(Scene.empty(296, height + 16), pen.drawn), Look.standard)
})
