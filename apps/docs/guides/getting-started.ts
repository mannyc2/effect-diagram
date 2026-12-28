/**
 * Getting started: install the library, draw a first diagram, draw one from Mermaid text, and what a diagram type
 * is. The install and the first drawing are the package README's own, word for word (the README's tests run the
 * first drawing); every other code block is a file under `getting-started/`, which test/guides.test.ts runs.
 */
import * as String from "effect/String"
import { json } from "../src/Example.ts"
import { text as drawText } from "./getting-started/draw.ts"
import { code, drawing, file, type Guide, page, section, shows, text } from "./guide.ts"

export const files = {
  first: "../../bench/fixtures/first-drawing.ts",
  draw: "guides/getting-started/draw.ts",
  schema: "guides/getting-started/schema.ts"
} as const

/** The package's README, from which the install comes. */
export const readme = "../../packages/effect-diagram/README.md"

/** The commands under the README's `## Install`, and the paragraph after them. */
export const installOf = (md: string): { readonly commands: string; readonly after: string } => {
  const m = /## Install\s+```sh\n([\s\S]*?)```\s+([\s\S]*?)\n\n## /.exec(md)
  if (m === null) throw new Error("the package's README has no sh block under its ## Install")
  return { commands: String.trim(m[1]!), after: String.replace(String.trim(m[2]!), /\s*\n\s*/g, " ") }
}

/** The pie the first drawing draws, as JSON: the model in the code, drawn on the page. */
export const pets = {
  title: "Pets adopted",
  slices: [{ label: "Dogs", value: 386 }, { label: "Cats", value: 85 }, { label: "Rats", value: 15 }]
}

export const guide: Guide = {
  group: "Start",
  files,
  page: (read) => {
    const install = installOf(read(readme))
    return page({
      id: "getting-started",
      title: "Getting started",
      lede: "Install the library, draw a diagram from a model and from Mermaid text, and see what a diagram type is.",
      blocks: [
        section("install", "Install"),
        text("install-what", "Add the library and Effect, which it is built on. The second line is only for PNGs."),
        code("install-code", "sh", install.commands),
        text("install-after", install.after),
        section("first", "A first drawing"),
        text(
          "first-what",
          "A diagram is a model: plain data that a type's Schema describes. Draw the model, then write the scene it " +
            "gives as SVG. `Text.layerBuiltin` measures the words with the tables the library ships, so the code " +
            "runs the same on a server and in a browser. `Layers.headless` from `effect-diagram/Layers` provides " +
            "that measure with everything else a program that draws, lays out or animates asks for, in one line, " +
            "and `Layers.render` adds a PNG rasterizer: [With Effect](/guides/effect#presets) lists the presets."
        ),
        file("first-code", files.first, read),
        drawing("first-drawn", { format: "json", type: "pie", text: json(pets) }, "The pie that code draws."),
        section("draw", "Draw a diagram from its text"),
        text(
          "draw-how",
          "Here the model comes from Mermaid text. The type's Mermaid codec is a Schema from text to model, so one " +
            "decode reads the text and checks it. `Diagram.draw` draws the model 390 px wide, and `Svg.write` " +
            "writes the SVG. `Text.metricsBuiltin` is what `Text.layerBuiltin` holds: the measure as the service " +
            "itself, for a program that needs no layer."
        ),
        file("draw-code", files.draw, read),
        drawing("draw-drawn", { format: "mermaid", text: drawText }, "That text, drawn."),
        text(
          "draw-more",
          "All 33 types read Mermaid this way. [Coming from Mermaid](/guides/mermaid) shows what else reads and " +
            "writes the same models: YAML, JSON, CSV and formats of your own."
        ),
        section("type", "What is a diagram type?"),
        text(
          "type-is",
          "A diagram type is a Schema plus how to draw it.",
          "The Schema says what a model of that diagram holds. A flowchart's model holds nodes and edges. A pie's " +
            "model holds slices. `Flowchart` is that Schema, so Schema's own functions work on it."
        ),
        file("type-code", files.schema, read),
        text(
          "type-adds",
          "On top of the Schema, a type carries what a Schema can't say:\n\n" +
            "- a name, `flowchart`;\n" +
            "- a drawing: the function that turns a model into a picture at a given width;\n" +
            "- its forms: the shapes it takes as the room narrows, widest first;\n" +
            "- checks of its own, beyond the Schema's;\n" +
            "- a guide: what it is for, what it is not for, and an example model.\n\n" +
            "`Diagram.toJsonSchema` gives the Schema as JSON Schema, so an agent can write a model without reading " +
            "any TypeScript. To make a type of your own, see [A type of your own](/guides/own-type)."
        ),
        section("describe", "Every drawing says what it shows"),
        text(
          "describe-what",
          "`Diagram.describe` puts a model into words: the type's own where it has them (how many messages pass " +
            "between whom, the range of a chart), else the title, the count of each kind of part and the first " +
            "labels. The drawing carries that description, so a screen reader says it, and an agent's check " +
            "answers with it."
        ),
        shows("describe-all", "a11y-describe-all"),
        section("imports", "Pay for what you draw"),
        text(
          "imports-what",
          "Every module and every type is an entry of its own, such as `effect-diagram/Diagram` and " +
            "`effect-diagram/types/gantt`. A page pays for the modules it imports and for each type it draws, " +
            "never for the rest."
        ),
        shows("bytes", "perf-bytes-per-import", { code: false }),
        section("next", "Where next"),
        text(
          "next-list",
          "- Diagrams already in Mermaid: [Coming from Mermaid](/guides/mermaid).\n" +
            "- A text with a mistake in it: [Check and fix](/guides/check-and-fix).\n" +
            "- Drawings for phones and wide screens: [Drawings that fit](/guides/responsive).\n" +
            "- Your own colours, light and dark: [Looks and themes](/guides/looks).\n" +
            "- Diagrams in CI, or for an agent: [The command line](/guides/cli) and " +
            "[Agents and MCP](/guides/agents).\n" +
            "- A picture that is no diagram: [Graphics of your own](/guides/visual).\n" +
            "- A diagram that moves, or that a reader drags: [Motion](/guides/motion), " +
            "[Dragging](/guides/dragging) and [Boards in code](/guides/boards).\n" +
            "- Your own rasterizer, layout engine or encoder: [With Effect](/guides/effect#providers)."
        )
      ]
    })
  }
}
