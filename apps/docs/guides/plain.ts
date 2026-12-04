/**
 * The plain guide, `/g/plain`, as a page document. It answers, in the reader's own questions, what a diagram type
 * is, where its parts are, and what happens to text with mistakes. Each code block is a file under `plain/` shown
 * whole, and the docs tests run those files; the facts in the prose (a problem's path, what salvage removed) are
 * checked against what the files return.
 */
import * as Problem from "effect-diagram/Problem"
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Schema from "effect/Schema"
import * as Page from "../src/Page.ts"
import { partLines } from "../src/parts.ts"
import { Line } from "./plain/custom.ts"
import { text as drawText } from "./plain/draw.ts"
import { input } from "./plain/mistakes.ts"

/** The files the guide shows, which the tests run. */
export const files = {
  schema: "guides/plain/schema.ts",
  draw: "guides/plain/draw.ts",
  custom: "guides/plain/custom.ts",
  mistakes: "guides/plain/mistakes.ts"
} as const

/** The guide's own types, beyond the 33: a diagram block whose source names one is drawn with it. */
export const types = { line: Line } as const

const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

const codeLines = (severity: Problem.Severity) =>
  Problem.codes.filter((c) => c.severity === severity).map((c) =>
    `- \`${c.code}\`: ${c.summary}${c.fix === undefined ? "" : ` Its fix ${c.fix}.`}`
  ).join("\n")

/** The page, given a way to read a file under `apps/docs` (the build and the tests each read them). */
export const plain = (read: (file: string) => string): Page.Page =>
  Page.make({
    id: "plain",
    title: "What a diagram is, plainly",
    lede: "A diagram type is a Schema plus how to draw it. Everything else here follows from that.",
    blocks: [
      { _tag: "heading", id: "type", level: 2, text: "What is a diagram type?" },
      {
        _tag: "text",
        id: "type-is",
        text: "A diagram type is a Schema plus how to draw it.\n\n" +
          "The Schema says what a model of that diagram holds. A flowchart's model holds nodes and edges. " +
          "A pie's model holds slices. `Flowchart` is that Schema, so Schema's own functions work on it."
      },
      { _tag: "code", id: "type-code", lang: "ts", code: read(files.schema), runs: files.schema },
      {
        _tag: "text",
        id: "type-adds",
        text: "On top of the Schema, a type carries what a Schema can't say:\n\n" +
          "- a name, `flowchart`;\n" +
          "- a drawing: the function that turns a model into a picture at a given width;\n" +
          "- its forms: the shapes it takes as the room narrows, widest first;\n" +
          "- checks of its own, beyond the Schema's;\n" +
          "- a guide: what it is for, what it is not for, and an example model.\n\n" +
          "`Diagram.toJsonSchema` gives the Schema as JSON Schema, so an agent can write a model without " +
          "reading any TypeScript."
      },
      { _tag: "heading", id: "draw", level: 2, text: "How do I draw one?" },
      {
        _tag: "text",
        id: "draw-how",
        text: "Give it a model and a width. Here the model comes from Mermaid text. The type's Mermaid codec is a " +
          "Schema from text to model, so one decode reads the text and checks it. `Diagram.draw` draws the model " +
          "390 px wide, and `Svg.write` writes the SVG."
      },
      { _tag: "code", id: "draw-code", lang: "ts", code: read(files.draw), runs: files.draw },
      {
        _tag: "diagram",
        id: "draw-drawn",
        diagram: { format: "mermaid", text: drawText },
        caption: "That text, drawn."
      },
      {
        _tag: "heading",
        id: "parts",
        level: 2,
        text: "A diagram is made of parts. Why is there no Part in that code?"
      },
      {
        _tag: "text",
        id: "parts-why",
        text: "Because the parts are marked in the type's Schema, once, by whoever wrote the type. You use the " +
          "type. You don't mark it again.\n\n" +
          "`Flowchart`'s Schema marks each list of parts with `Part.collection`, and each field that names a " +
          `part with \`Part.ref\`:\n\n${partLines(Flowchart).join("\n")}`
      },
      {
        _tag: "text",
        id: "parts-use",
        text: "The library reads those marks to check a model. An edge whose `to` names no node is a " +
          "`dangling-ref`. Two nodes with one id are a `duplicate-id`. The marks also name the parts in the " +
          "picture: each shape in the SVG carries the part it draws in `data-mark`, such as `nodes/read`.\n\n" +
          "Every type page lists its parts this way."
      },
      { _tag: "heading", id: "custom", level: 2, text: "So when do I write Part?" },
      {
        _tag: "text",
        id: "custom-when",
        text: "When you make a type of your own. Here is a small one: a line of stops, like a transit line's " +
          "strip map. `stops` and `hops` are its parts, and a hop's `from` and `to` each name a stop."
      },
      { _tag: "code", id: "custom-code", lang: "ts", code: read(files.custom), runs: files.custom },
      {
        _tag: "text",
        id: "custom-checks",
        text: "That is all the checking needs. From the two marks, the library knows that a hop to a stop that " +
          "isn't there is a `dangling-ref`, offers the nearest stop as the fix, and can drop the hop to draw " +
          "the rest. The type's example is the four stages one `Diagram.drawUnknown` runs, as spans."
      },
      {
        _tag: "diagram",
        id: "custom-drawn",
        diagram: { format: "json", text: json(Line.guide.example), type: "line" },
        caption: "The line type's own example, drawn by its drawing function."
      },
      {
        _tag: "text",
        id: "custom-more",
        text: "A larger one draws BART's Yellow line from the operator's GTFS feed, across a wide screen and down " +
          "a phone: [its sheet](/e/custom-route-strip) shows the type's code, and what `Diagram.network` draws " +
          "from its Schema alone before the type has a drawing of its own."
      },
      { _tag: "heading", id: "mistakes", level: 2, text: "My text has a mistake. What happens?" },
      {
        _tag: "text",
        id: "mistakes-what",
        text: "That depends on what you ask. Here an edge goes to `chek`, but the node is `check`."
      },
      { _tag: "code", id: "mistakes-code", lang: "ts", code: read(files.mistakes), runs: files.mistakes },
      {
        _tag: "text",
        id: "mistakes-calls",
        text: "Four questions, four calls:\n\n" +
          "- **Is it right?** `Diagram.check` gives back the model, or every problem. Here it fails.\n" +
          "- **What is wrong?** `Diagram.problems` lists each problem with its code, where it is, and its fix. " +
          "Here there is one: `dangling-ref` at `/edges/write->chek/to`, and its fix \"retargets chek to check, " +
          "the nearest id\".\n" +
          "- **Can I see it anyway?** `Diagram.drawUnknown` draws it anyway, and hands back the problems with " +
          "the drawing.\n" +
          "- **Can I have the repaired model, without a drawing?** `Diagram.salvage` gives back the model it " +
          "would draw, the changes it made, and the problems.\n\n" +
          "The path names parts by id, not by position. An edge with no id is known by its ends, `write->chek`."
      },
      {
        _tag: "diagram",
        id: "mistakes-drawn",
        diagram: { format: "json", text: json(input), type: "flowchart" },
        caption: "The text with the mistake, drawn anyway: both nodes, and no edge."
      },
      { _tag: "heading", id: "salvage", level: 2, text: "Isn't drawing anyway just an option when I draw?" },
      {
        _tag: "text",
        id: "salvage-is",
        text: "It is, and that option is `drawUnknown`. It runs `salvage`, then `draw`.\n\n" +
          "- `draw` takes a model that is already right. Its type says so: a flowchart model, not unknown input.\n" +
          "- `drawUnknown` takes anything: text a codec read, JSON from an agent, a half-written file. It repairs " +
          "what it safely can, draws what is left, and tells you what it did.\n\n" +
          "`salvage` is that first half on its own, for callers who want the repaired model and no picture. " +
          "An agent's `check` tool returns it, so the agent can keep editing.\n\n" +
          "`effect-diagram check --fix` does something else. It makes the fixes the problems offer (here, the " +
          "edge to `chek` retargeted to `check`) and leaves the rest for you. Salvage's removals are never " +
          "written to your file."
      },
      {
        _tag: "note",
        id: "salvage-safe",
        text: "Salvage makes only the fixes that can't be wrong. Above, it removed the edge to `chek`. It did not " +
          "guess that you meant `check`: that guess is the problem's fix, for you, an agent or `check --fix` " +
          "to apply."
      },
      { _tag: "heading", id: "codes", level: 2, text: "Every problem code" },
      {
        _tag: "text",
        id: "codes-about",
        text: `These are the library's own ${Problem.codes.length} codes. A type can add codes of its own, named ` +
          "after it, such as `pie/no-slices`. Each problem names its code, where it is and what it says; " +
          `${Problem.codes.filter((c) => c.fix !== undefined).length} of these codes also come with a fix.`
      },
      { _tag: "heading", id: "codes-error", level: 3, text: "Errors" },
      { _tag: "text", id: "codes-error-list", text: codeLines("error") },
      { _tag: "heading", id: "codes-warning", level: 3, text: "Warnings" },
      { _tag: "text", id: "codes-warning-list", text: codeLines("warning") },
      { _tag: "heading", id: "codes-info", level: 3, text: "Notes" },
      { _tag: "text", id: "codes-info-list", text: codeLines("info") }
    ]
  })
