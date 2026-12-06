/**
 * A type of your own: where a type's parts are marked, and a small type made from a Schema and a drawing. The type
 * is a file under `own-type/`, which test/guides.test.ts runs; its checks, which come from its two marks, are checked
 * against what the prose says. Then a larger type from the catalog.
 */
import { Flowchart } from "effect-diagram/types/flowchart"
import * as Schema from "effect/Schema"
import { partLines } from "../src/parts.ts"
import { drawing, file, type Guide, page, section, shows, text } from "./guide.ts"
import { Line } from "./own-type/line.ts"

export const files = { line: "guides/own-type/line.ts" } as const

/** The guide's own type: a diagram block whose source names `line` is drawn with it. */
export const types = { line: Line } as const

const json = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown, { space: 2 }))

export const guide: Guide = {
  group: "Going further",
  files,
  types,
  page: (read) =>
    page({
      id: "own-type",
      title: "A type of your own",
      lede: "Make a diagram type the library doesn't have: a Schema for its model, with its parts marked, and a " +
        "function that draws it.",
      blocks: [
        section("parts", "Where a type's parts are marked"),
        text(
          "parts-why",
          "In a type's Schema, once, by whoever wrote the type. Drawing a flowchart never names a part: the type " +
            "already marks them.\n\n" +
            "`Flowchart`'s Schema marks each list of parts with `Part.collection`, and each field that names a part " +
            `with \`Part.ref\`:\n\n${partLines(Flowchart).join("\n")}`
        ),
        text(
          "parts-use",
          "The library reads those marks to check a model. An edge whose `to` names no node is a `dangling-ref`. " +
            "Two nodes with one id are a `duplicate-id`. The marks also name the parts in the picture: each shape in " +
            "the SVG carries the part it draws in `data-mark`, such as `nodes/read`.\n\n" +
            "Every type's page lists its parts this way."
        ),
        section("custom", "Make one"),
        text(
          "custom-when",
          "Here is a small type: a line of stops, like a transit line's strip map. `stops` and `hops` are its parts, " +
            "and a hop's `from` and `to` each name a stop."
        ),
        file("custom-code", files.line, read),
        text(
          "custom-checks",
          "That is all the checking needs. From the two marks, the library knows that a hop to a stop that isn't " +
            "there is a `dangling-ref`, offers the nearest stop as the fix, and can drop the hop to draw the rest. " +
            "The type's example is the four stages one `Diagram.drawUnknown` runs, as spans."
        ),
        drawing(
          "custom-drawn",
          { format: "json", text: json(Line.guide.example), type: "line" },
          "The line type's own example, drawn by its drawing function."
        ),
        section("larger", "A larger one"),
        text(
          "larger-what",
          "This type draws BART's Yellow line from the operator's GTFS feed, across a wide screen and down a phone. " +
            "Its Schema marks its parts the same way, so the library checks a model of it before it has a drawing at " +
            "all, and `Diagram.network` draws one from the Schema's parts alone."
        ),
        shows("route", "custom-route-strip"),
        text(
          "larger-more",
          "More types of their own are among [the examples](/examples/custom): a periodic table, a commit calendar " +
            "and a coverage matrix."
        )
      ]
    })
}
