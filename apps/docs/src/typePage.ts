/**
 * A type's page as a page document, built from what the type itself says (its guide, its catalog of parts, its
 * Mermaid keyword), its one-liner example drawn at 390 and 1440 px, the problem codes it declares beyond the
 * library's own (`Diagram.codes`), and its examples, drawn or planned. The character edits a reader's copy of this
 * document like any guide's.
 */
import * as Mermaid from "effect-diagram/Mermaid"
import * as Problem from "effect-diagram/Problem"
import * as Array from "effect/Array"
import * as String from "effect/String"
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
}

/** A code as the page lists it: its name, severity and summary, and what its fix does when it has one. */
const codeLine = (c: Problem.TypeCodeInfo): string =>
  `- \`${c.code}\` (${c.severity}): ${c.summary}${c.fix === undefined ? "" : ` Its fix ${c.fix}.`}`

export const typePage = ({ example, examples, key }: TypeInput): Page.Page => {
  const codec = codecs[key]
  const d = codec.diagram
  const name = names[key]
  const collections = d.catalog.collections
  const parts = partLines(d)
  const mermaid = example.format === "mermaid" ? example.text : Mermaid.write(codec)(d.guide.example).text
  const source: Page.Source = example.format === "mermaid"
    ? { format: "mermaid", text: example.text }
    : { format: example.format, text: example.text, type: key }
  const lowerName = String.toLowerCase(name)
  const codeList = Array.join(Array.map(d.codes, codeLine), "\n")
  const drawn = Array.filter(examples, (e) => e.drawn)
  const planned = Array.filter(examples, (e) => !e.drawn)
  return Page.make({
    id: key,
    title: name,
    lede: d.guide.use,
    blocks: [
      { _tag: "text", id: "avoid", text: `Not for: ${d.guide.avoid}` },
      { _tag: "heading", id: "parts", level: 2, text: "The parts its model names" },
      {
        _tag: "text",
        id: "parts-list",
        text: collections.length === 0
          ? `A ${lowerName} model names no parts: it is one record.`
          : `The model Schema marks these with \`Part.collection\`, and every reference with \`Part.ref\`:\n\n${
            Array.join(parts, "\n")
          }`
      },
      { _tag: "heading", id: "mermaid", level: 2, text: "Its Mermaid" },
      {
        _tag: "text",
        id: "keyword",
        text: `A text whose first word is \`${codec.keyword}\` reads as a ${lowerName}.`
      },
      { _tag: "code", id: "mermaid-text", lang: "mermaid", code: mermaid },
      { _tag: "heading", id: "forms", level: 2, text: "At 390 and 1440 px" },
      { _tag: "diagram", id: "at-390", diagram: source, caption: `${example.title}, at 390 px`, width: 390 },
      { _tag: "diagram", id: "at-1440", diagram: source, caption: `${example.title}, at 1440 px`, width: 1440 },
      { _tag: "heading", id: "codes", level: 2, text: "Its problem codes" },
      {
        _tag: "text",
        id: "codes-list",
        text: d.codes.length === 0
          ? `A ${lowerName} declares no codes of its own: it raises the library's ${Problem.codes.length}, which ` +
            "[the guide lists](/guides/check-and-fix#codes)."
          : `Its checks and drawing raise these beyond the library's own:\n\n${codeList}\n\n` +
            `It raises the library's ${Problem.codes.length} as well, which [the guide lists](/guides/check-and-fix#codes).`
      },
      { _tag: "heading", id: "examples", level: 2, text: "Its examples" },
      {
        _tag: "text",
        id: "examples-list",
        text: Array.join([
          ...Array.map(drawn, (e) => `- [${e.title}](/e/${e.id}), level ${e.level}`),
          ...Array.map(planned, (e) => `- ${e.title}, level ${e.level}: not drawn yet (${e.cite})`)
        ], "\n")
      }
    ]
  })
}
