/**
 * A type's page as a page document, built from what the type itself says (its guide, its catalog of parts, its
 * Mermaid keyword), its one-liner example drawn at 390 and 1440 px, the problem codes its drawings raised, and its
 * examples, drawn or planned. The character edits a reader's copy of this document like any guide's.
 */
import * as Mermaid from "effect-diagram/Mermaid"
import type * as Problem from "effect-diagram/Problem"
import type { Example } from "./Example.ts"
import * as Page from "./Page.ts"
import { partLines } from "./parts.ts"
import type { Entry } from "./search.ts"
import { codecs, names } from "./types.ts"
import type { Key } from "./types.ts"

export interface TypeInput {
  readonly key: Key
  /** The example the page draws: the type's one-liner. */
  readonly example: Example
  readonly examples: ReadonlyArray<Entry>
  /** The codes its examples raised when read and drawn, with how often. */
  readonly codes: ReadonlyArray<{ readonly code: string; readonly severity: Problem.Severity; readonly count: number }>
}

export const typePage = ({ codes, example, examples, key }: TypeInput): Page.Page => {
  const codec = codecs[key]
  const d = codec.diagram
  const name = names[key]
  const collections = d.catalog.collections
  const parts = partLines(d)
  const mermaid = example.format === "mermaid" ? example.text : Mermaid.write(codec)(d.guide.example).text
  const source: Page.Source = example.format === "mermaid"
    ? { format: "mermaid", text: example.text }
    : { format: example.format, text: example.text, type: key }
  const drawn = examples.filter((e) => e.drawn)
  const planned = examples.filter((e) => !e.drawn)
  return Page.make({
    id: key,
    title: name,
    lede: d.guide.use,
    blocks: [
      { _tag: "heading", id: "draws", level: 2, text: "What it draws" },
      { _tag: "text", id: "use", text: `${d.guide.use}\n\nNot for: ${d.guide.avoid}` },
      { _tag: "heading", id: "parts", level: 2, text: "The parts its model names" },
      {
        _tag: "text",
        id: "parts-list",
        text: collections.length === 0
          ? `A ${name.toLowerCase()} model names no parts: it is one record.`
          : `The model Schema marks these with \`Part.collection\`, and every reference with \`Part.ref\`:\n\n${
            parts.join("\n")
          }`
      },
      { _tag: "heading", id: "mermaid", level: 2, text: "Its Mermaid" },
      { _tag: "text", id: "keyword", text: `A text whose first word is \`${codec.keyword}\` reads as a ${name.toLowerCase()}.` },
      { _tag: "code", id: "mermaid-text", lang: "mermaid", code: mermaid },
      { _tag: "heading", id: "forms", level: 2, text: "At 390 and 1440 px" },
      { _tag: "diagram", id: "at-390", diagram: source, caption: `${example.title}, at 390 px`, width: 390 },
      { _tag: "diagram", id: "at-1440", diagram: source, caption: `${example.title}, at 1440 px`, width: 1440 },
      { _tag: "heading", id: "codes", level: 2, text: "Its problem codes" },
      {
        _tag: "text",
        id: "codes-list",
        text: `${
          codes.length === 0
            ? "Its examples read and drew with no problems."
            : `What reading and drawing its examples at 390 and 1440 px reported:\n\n${
              codes.map((c) => `- \`${c.code}\` (${c.severity}), ${c.count} time${c.count === 1 ? "" : "s"}`).join("\n")
            }`
        }\n\nEvery type can raise the library's built-in codes; [the guide lists them](/g/plain#codes).`
      },
      { _tag: "heading", id: "examples", level: 2, text: "Its examples" },
      {
        _tag: "text",
        id: "examples-list",
        text: [
          ...drawn.map((e) => `- [${e.title}](/e/${e.id}), level ${e.level}`),
          ...planned.map((e) => `- ${e.title}, level ${e.level}: not drawn yet (${e.cite})`)
        ].join("\n")
      }
    ]
  })
}
